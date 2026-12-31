import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.tables import CompetitorWatch
from app.services.ai_copilot import find_ungrounded_numbers, verify_numbers_grounded
from app.services.alerts_hub import AlertsHub, send_telegram_alert
from app.services.competitors import (
    CompetitorScraper,
    CssSelectorExtractor,
    DemoFeedExtractor,
    JsonLdExtractor,
    check_competitor_watch,
)
from app.services.reviews_seo import classify_review, generate_review_reply, scrub_pii
from app.services.unit_econ import calculate_unit_economics


def test_unit_economics_math_and_tax_systems():
    res_usn6 = calculate_unit_economics(
        price_rub=3000.0,
        cost_rub=1000.0,
        commission_pct=15.0,
        logistics_rub=100.0,
        storage_rub_day=1.5,
        storage_days=30,
        buyout_pct=80.0,
        ad_drr_pct=10.0,
        tax_system="usn6",
        return_logistics_rub=50.0,
    )
    assert res_usn6["effective_logistics_rub"] == pytest.approx(110.0, abs=0.01)
    assert res_usn6["commission_rub"] == pytest.approx(450.0, abs=0.01)
    assert res_usn6["storage_rub"] == pytest.approx(45.0, abs=0.01)
    assert res_usn6["ad_spend_rub"] == pytest.approx(300.0, abs=0.01)
    assert res_usn6["tax_rub"] == pytest.approx(180.0, abs=0.01)
    assert res_usn6["net_profit_rub"] == pytest.approx(915.0, abs=0.01)
    assert res_usn6["margin_pct"] == pytest.approx(30.5, abs=0.01)
    assert res_usn6["roi_pct"] == pytest.approx(91.5, abs=0.01)
    assert set(res_usn6["breakdown"].keys()) == {
        "cogs_rub",
        "commission_rub",
        "logistics_rub",
        "storage_rub",
        "ad_spend_rub",
        "tax_rub",
        "net_profit_rub",
    }

    breakeven_check = calculate_unit_economics(
        price_rub=res_usn6["breakeven_price_rub"],
        cost_rub=1000.0,
        commission_pct=15.0,
        logistics_rub=100.0,
        storage_rub_day=1.5,
        storage_days=30,
        buyout_pct=80.0,
        ad_drr_pct=10.0,
        tax_system="usn6",
        return_logistics_rub=50.0,
    )
    assert abs(breakeven_check["net_profit_rub"]) < 0.2

    res_npd4 = calculate_unit_economics(
        price_rub=3000.0,
        cost_rub=1000.0,
        commission_pct=15.0,
        logistics_rub=100.0,
        tax_system="npd4",
    )
    assert res_npd4["tax_rub"] == pytest.approx(120.0, abs=0.01)

    res_usn15_loss = calculate_unit_economics(
        price_rub=1000.0,
        cost_rub=950.0,
        commission_pct=20.0,
        logistics_rub=100.0,
        tax_system="usn15",
    )
    assert res_usn15_loss["tax_rub"] == 0.0
    assert res_usn15_loss["net_profit_rub"] < 0


@pytest.mark.asyncio
async def test_analytics_overview_and_store_filter(client: httpx.AsyncClient, demo_auth: dict):
    resp = await client.get(
        "/api/v1/analytics/overview",
        params={"days": 30},
        headers=demo_auth["headers"],
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["days"] == 30
    kpis = data["kpis"]
    assert kpis["revenue_rub"] > 0
    assert kpis["orders_qty"] > 0
    assert kpis["sales_qty"] > 0
    assert kpis["low_stock_count"] >= 2
    assert kpis["unread_alerts_count"] >= 1

    assert len(data["series"]) == 30
    assert len(data["abc"]) == 12
    assert len(data["store_breakdown"]) == 2

    total_share = sum(item["share_pct"] for item in data["abc"])
    assert 99.0 <= total_share <= 101.0
    abc_classes = {item["abc_class"] for item in data["abc"]}
    assert "A" in abc_classes

    low_skus = [item for item in data["abc"] if item["days_of_stock_left"] < item["min_stock_days"]]
    assert len(low_skus) >= 2
    assert all(item["restock_qty"] > 0 for item in low_skus)

    first_store_id = data["store_breakdown"][0]["store_id"]
    store_resp = await client.get(
        "/api/v1/analytics/overview",
        params={"days": 14, "store_id": first_store_id},
        headers=demo_auth["headers"],
    )
    assert store_resp.status_code == 200
    store_data = store_resp.json()
    assert len(store_data["store_breakdown"]) == 1
    assert store_data["kpis"]["revenue_rub"] < kpis["revenue_rub"]


@pytest.mark.asyncio
async def test_products_crud_calc_and_pricelist_import(client: httpx.AsyncClient, demo_auth: dict):
    list_resp = await client.get(
        "/api/v1/products",
        params={"marketplace": "wb", "search": "худи"},
        headers=demo_auth["headers"],
    )
    assert list_resp.status_code == 200
    items = list_resp.json()
    assert len(items) == 1
    assert items[0]["sku"] == "WB-HUD-001"
    assert items[0]["days_of_stock_left"] is not None

    create_resp = await client.post(
        "/api/v1/products",
        json={
            "sku": "WB-TEST-999",
            "title": "Тестовый свитшот хлопок",
            "category": "Одежда",
            "marketplace": "wb",
            "price_rub": 2490.0,
            "cost_rub": 800.0,
            "stock_qty": 50,
        },
        headers=demo_auth["headers"],
    )
    assert create_resp.status_code == 201
    created = create_resp.json()
    assert created["sku"] == "WB-TEST-999"

    patch_resp = await client.patch(
        f"/api/v1/products/{created['id']}",
        json={"price_rub": 2690.0, "stock_qty": 75},
        headers=demo_auth["headers"],
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["price_rub"] == 2690.0
    assert patch_resp.json()["stock_qty"] == 75

    calc_resp = await client.post(
        "/api/v1/products/unit-economics/calc",
        json={
            "price_rub": 3490.0,
            "cost_rub": 1180.0,
            "commission_pct": 19.0,
            "logistics_rub": 125.0,
            "buyout_pct": 68.0,
            "ad_drr_pct": 8.5,
            "tax_system": "usn6",
        },
        headers=demo_auth["headers"],
    )
    assert calc_resp.status_code == 200
    calc_data = calc_resp.json()
    assert calc_data["net_profit_rub"] > 0
    assert calc_data["breakeven_price_rub"] > 1180.0

    csv_payload = "sku;cost_rub\nWB-HUD-001;1298,00\nOZ-SER-007;341\nUNKNOWN-SKU;500\n"
    import_resp = await client.post(
        "/api/v1/products/import-pricelist",
        json={"csv_text": csv_payload},
        headers=demo_auth["headers"],
    )
    assert import_resp.status_code == 200
    imp = import_resp.json()
    assert imp["updated_count"] == 2
    assert imp["unmatched_rows"] == ["UNKNOWN-SKU"]
    by_sku = {c["sku"]: c for c in imp["changes"]}
    assert by_sku["WB-HUD-001"]["old_cost"] == 1180.0
    assert by_sku["WB-HUD-001"]["new_cost"] == 1298.0
    assert by_sku["WB-HUD-001"]["delta_pct"] == 10.0

    file_resp = await client.post(
        "/api/v1/products/import-pricelist",
        files={"file": ("supplier.csv", b"sku,cost_rub\nWB-TEST-999,880\n", "text/csv")},
        headers=demo_auth["headers"],
    )
    assert file_resp.status_code == 200
    assert file_resp.json()["updated_count"] == 1


@pytest.mark.asyncio
async def test_competitor_scraper_retry_and_extractors():
    html_jsonld = """
    <html><head>
    <script type="application/ld+json">
      {"@type": "Product", "name": "Test", "offers": {"price": "2490", "availability": "https://schema.org/InStock"}}
    </script>
    </head><body></body></html>
    """
    attempts = {"count": 0}
    seen_uas: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        attempts["count"] += 1
        seen_uas.append(request.headers.get("user-agent", ""))
        if attempts["count"] < 3:
            return httpx.Response(503, text="Service Unavailable")
        return httpx.Response(200, text=html_jsonld)

    transport = httpx.MockTransport(handler)
    scraper = CompetitorScraper(max_concurrency=5, max_retries=3, retry_delay=0.01, transport=transport)
    result = await scraper.scrape("https://example-marketplace.test/item/1")
    assert attempts["count"] == 3
    assert len(set(seen_uas)) == 3
    assert result.price_rub == 2490.0
    assert result.in_stock is True
    assert result.source == "json_ld"

    css_html = '<html><body><div class="my-price">1 850 ₽</div><span>Нет в наличии</span></body></html>'
    css_res = CssSelectorExtractor().extract(css_html, css_selector=".my-price")
    assert css_res is not None
    assert css_res.price_rub == 1850.0
    assert css_res.in_stock is False

    ld_res = JsonLdExtractor().extract(html_jsonld)
    assert ld_res is not None and ld_res.price_rub == 2490.0

    demo_res = DemoFeedExtractor().extract("demo://wb-hoodie", last_price=3290.0, step=0)
    assert demo_res.price_rub > 0


@pytest.mark.asyncio
async def test_competitor_events_and_api_flow(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    demo_auth: dict,
):
    list_resp = await client.get("/api/v1/competitors", headers=demo_auth["headers"])
    assert list_resp.status_code == 200
    watches = list_resp.json()
    assert len(watches) == 6
    first_id = watches[0]["id"]

    check_resp = await client.post(
        f"/api/v1/competitors/{first_id}/check",
        headers=demo_auth["headers"],
    )
    assert check_resp.status_code == 200
    checked = check_resp.json()
    assert checked["watch_id"] == first_id
    assert checked["price_rub"] > 0
    assert isinstance(checked["alerts_created"], int)

    hist_resp = await client.get(
        f"/api/v1/competitors/{first_id}/history",
        headers=demo_auth["headers"],
    )
    assert hist_resp.status_code == 200
    assert len(hist_resp.json()) >= 8

    create_resp = await client.post(
        "/api/v1/competitors",
        json={
            "title": "Конкурент тест Mock",
            "marketplace": "wb",
            "url": "https://shop.test/product-42",
            "target_price_rub": 2500.0,
            "drop_threshold_pct": 5.0,
            "last_price_rub": 3000.0,
        },
        headers=demo_auth["headers"],
    )
    assert create_resp.status_code == 201
    new_watch_id = create_resp.json()["id"]

    watch_obj = (
        await db_session.execute(
            select(CompetitorWatch).where(CompetitorWatch.id == new_watch_id)
        )
    ).scalar_one()

    drop_html = """
    <html><body>
      <span class="price">2 400 ₽</span>
      <div>Нет в наличии</div>
    </body></html>
    """
    transport = httpx.MockTransport(lambda req: httpx.Response(200, text=drop_html))
    ev_res = await check_competitor_watch(db_session, watch_obj, transport=transport, retry_delay=0.01)
    assert "price_drop" in ev_res["events"]
    assert "target_reached" in ev_res["events"]
    assert "out_of_stock" in ev_res["events"]
    assert ev_res["alerts_created"] == 3

    del_resp = await client.delete(
        f"/api/v1/competitors/{new_watch_id}",
        headers=demo_auth["headers"],
    )
    assert del_resp.status_code == 200
    assert del_resp.json()["deleted"] is True


def test_anti_hallucination_verifier():
    gt = [1450000.0, 290000.0, 20.0, 8.5, 30.0, 4.2]
    grounded_text = (
        "Сводка за 30 дн.: выручка 1 450 000 ₽, чистая прибыль 290 000 ₽ "
        "(маржа 20.0%), ДРР 8.5%. По WB-HUD-001 запас 4.2 дн.\n"
        "1. Проверьте поставки.\n2. Снизьте ДРР."
    )
    assert verify_numbers_grounded(grounded_text, gt) is True
    assert find_ungrounded_numbers(grounded_text, gt) == []

    hallucinated_text = (
        "За 30 дн. выручка составила 9 999 000 ₽ при марже 64.5% и потерях 550 000 ₽."
    )
    assert verify_numbers_grounded(hallucinated_text, gt) is False
    bad = find_ungrounded_numbers(hallucinated_text, gt)
    assert 9999000.0 in bad
    assert 64.5 in bad
    assert 550000.0 in bad


@pytest.mark.asyncio
async def test_ai_copilot_seo_and_reviews(client: httpx.AsyncClient, demo_auth: dict):
    for q in (
        "Какие товары тянут прибыль вниз?",
        "Где критические остатки на 7 дней?",
        "Оцени ДРР и демпинг конкурентов",
    ):
        resp = await client.post(
            "/api/v1/ai/copilot/ask",
            json={"question": q, "days": 30},
            headers=demo_auth["headers"],
        )
        assert resp.status_code == 200
        body = resp.json()
        assert body["verified"] is True
        assert body["mode"] == "local_verified"
        assert len(body["citations"]) >= 5
        assert all(not isinstance(c["value"], (dict, list)) for c in body["citations"])
        assert "\u2014" not in body["answer"]

    hist_resp = await client.get("/api/v1/ai/copilot/history", headers=demo_auth["headers"])
    assert hist_resp.status_code == 200
    assert len(hist_resp.json()) == 3

    products = (await client.get("/api/v1/products", headers=demo_auth["headers"])).json()
    first_pid = products[0]["id"]

    seo_resp = await client.post(
        "/api/v1/ai/seo/generate",
        json={"product_id": first_pid, "marketplace": "wb"},
        headers=demo_auth["headers"],
    )
    assert seo_resp.status_code == 200
    seo = seo_resp.json()
    assert seo["title"]
    assert len(seo["title"]) <= 60
    assert len(seo["bullets"]) == 5
    assert len(seo["keywords"]) >= 5

    rev_create = await client.post(
        "/api/v1/ai/reviews",
        json={
            "product_id": first_pid,
            "marketplace": "wb",
            "author_name": "Иван +7 999 123-45-67",
            "rating": 1,
            "text": "Пришел брак, коробка порвана, доставка опоздала! Пишите на test@example.com",
        },
        headers=demo_auth["headers"],
    )
    assert rev_create.status_code == 201
    created_rev = rev_create.json()
    assert created_rev["sentiment"] == "negative"
    assert "брак" in created_rev["tags"]
    assert "доставка" in created_rev["tags"]

    unreplied_before = (
        await client.get(
            "/api/v1/ai/reviews",
            params={"unreplied_only": True},
            headers=demo_auth["headers"],
        )
    ).json()
    assert len(unreplied_before) >= 1

    batch_resp = await client.post(
        "/api/v1/ai/reviews/batch-reply",
        json={},
        headers=demo_auth["headers"],
    )
    assert batch_resp.status_code == 200
    batch_data = batch_resp.json()
    assert batch_data["replied_count"] == len(unreplied_before)
    for rev in batch_data["reviews"]:
        assert rev["reply_text"]
        assert rev["replied_at"] is not None
        assert "+7 999" not in rev["reply_text"]
        assert "test@example.com" not in rev["reply_text"]
        assert "\u2014" not in rev["reply_text"]

    assert scrub_pii("Тел +7 (999) 111-22-33 и a@b.ru") == "Тел [телефон скрыт] и [email скрыт]"
    s, tags = classify_review("Маломерит на размер", 3)
    assert "размер" in tags
    assert generate_review_reply("Анна", 5, "Супер качество", "Худи", "positive", ["качество"])


@pytest.mark.asyncio
async def test_alerts_endpoints_and_hub(client: httpx.AsyncClient, demo_auth: dict):
    list_resp = await client.get("/api/v1/alerts", headers=demo_auth["headers"])
    assert list_resp.status_code == 200
    alerts = list_resp.json()
    assert len(alerts) >= 8

    unread = [a for a in alerts if not a["is_read"]]
    assert len(unread) >= 2
    first_unread_id = unread[0]["id"]

    read_resp = await client.post(
        f"/api/v1/alerts/{first_unread_id}/read",
        headers=demo_auth["headers"],
    )
    assert read_resp.status_code == 200
    assert read_resp.json()["is_read"] is True

    read_all_resp = await client.post(
        "/api/v1/alerts/read-all",
        headers=demo_auth["headers"],
    )
    assert read_all_resp.status_code == 200
    assert read_all_resp.json()["ok"] is True
    assert read_all_resp.json()["updated"] >= 1

    class DummyWebSocket:
        def __init__(self) -> None:
            self.accepted = False
            self.sent: list[dict] = []

        async def accept(self) -> None:
            self.accepted = True

        async def send_json(self, payload: dict) -> None:
            self.sent.append(payload)

    hub = AlertsHub()
    ws = DummyWebSocket()
    await hub.connect(1, ws)
    sent_count = await hub.broadcast(1, {"id": 10, "title": "Тест", "message": "Ок"})
    assert ws.accepted is True
    assert sent_count == 1
    assert ws.sent[0]["type"] == "alert"
    hub.disconnect(1, ws)
    assert hub.active_count(1) == 0

    tg_res = await send_telegram_alert("Тест", "Сообщение", severity="warning")
    assert tg_res["dry_run"] is True


def test_alerts_websocket_route(test_app, demo_auth: dict):
    from starlette.testclient import TestClient

    sync_client = TestClient(test_app)
    with sync_client.websocket_connect(
        f"/api/v1/ws/alerts?token={demo_auth['token']}"
    ) as ws:
        welcome = ws.receive_json()
        assert welcome["type"] == "connected"
        assert welcome["workspace_id"] == demo_auth["workspace"].id
        ws.send_text("ping")
        pong = ws.receive_json()
        assert pong == {"type": "pong"}
