import json
from typing import Any

import httpx
import pytest

from omnimarket_sdk import OmniMarketAPIError, OmniMarketClient
from omnimarket_sdk.cli import run_cli


def _make_mock_transport(captured: list[httpx.Request]) -> httpx.MockTransport:
    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        path = request.url.path

        if request.method == "GET" and path == "/health":
            return httpx.Response(
                200,
                json={"status": "ok", "service": "omnimarket-os", "version": "1.0.0"},
            )

        if request.method == "POST" and path == "/api/v1/auth/demo":
            return httpx.Response(
                200,
                json={
                    "access_token": "jwt-demo-token-123",
                    "token_type": "bearer",
                    "role": "owner",
                    "user": {"id": 1, "email": "demo@omnimarket.ru", "full_name": "Demo Seller"},
                    "workspace": {"id": 1, "name": "Селлер Плюс", "plan": "pro", "tax_system": "usn6"},
                },
            )

        if request.method == "GET" and path == "/api/v1/analytics/overview":
            days = int(request.url.params.get("days", "30"))
            return httpx.Response(
                200,
                json={
                    "days": days,
                    "kpis": {
                        "revenue_rub": 1850000.0,
                        "net_profit_rub": 412000.0,
                        "margin_pct": 22.3,
                        "drr_pct": 7.4,
                        "orders_qty": 920,
                        "sales_qty": 765,
                        "returns_qty": 41,
                        "low_stock_count": 2,
                        "unread_alerts_count": 3,
                    },
                    "series": [
                        {
                            "date": "2026-12-30",
                            "revenue_rub": 62000.0,
                            "net_profit_rub": 14100.0,
                            "ad_spend_rub": 4500.0,
                            "orders_qty": 31,
                        }
                    ],
                    "abc": [
                        {
                            "sku": "WB-HOODIE-01",
                            "title": "Худи оверсайз",
                            "marketplace": "wb",
                            "revenue_rub": 540000.0,
                            "net_profit_rub": 128000.0,
                            "margin_pct": 23.7,
                            "share_pct": 29.2,
                            "abc_class": "A",
                            "stock_qty": 45,
                            "days_of_stock_left": 18.0,
                            "restock_qty": 0,
                        }
                    ],
                    "store_breakdown": [
                        {
                            "store_id": 1,
                            "name": "WB Основной",
                            "marketplace": "wb",
                            "revenue_rub": 1200000.0,
                            "net_profit_rub": 270000.0,
                            "orders_qty": 610,
                        }
                    ],
                },
            )

        if request.method == "GET" and path == "/api/v1/products":
            return httpx.Response(
                200,
                json=[
                    {
                        "id": 10,
                        "store_id": 1,
                        "sku": "WB-HOODIE-01",
                        "title": "Худи оверсайз",
                        "category": "Одежда",
                        "marketplace": "wb",
                        "price_rub": 3290.0,
                        "cost_rub": 1150.0,
                        "commission_pct": 18.0,
                        "logistics_rub": 140.0,
                        "storage_rub_day": 1.8,
                        "buyout_pct": 78.0,
                        "stock_qty": 45,
                        "min_stock_days": 14,
                    }
                ],
            )

        if request.method == "POST" and path == "/api/v1/products/unit-economics/calc":
            body: dict[str, Any] = json.loads(request.content.decode("utf-8"))
            assert body["price_rub"] == 3290.0
            return httpx.Response(
                200,
                json={
                    "net_profit_rub": 742.5,
                    "margin_pct": 22.57,
                    "roi_pct": 64.57,
                    "breakeven_price_rub": 2310.0,
                    "breakdown": {"cogs": 1150.0, "commission": 592.2, "tax": 197.4},
                },
            )

        if request.method == "POST" and path == "/api/v1/ai/copilot/ask":
            body = json.loads(request.content.decode("utf-8"))
            return httpx.Response(
                200,
                json={
                    "session_id": 5,
                    "question": body["question"],
                    "answer": "Выручка составила 1 850 000 руб., маржа 22.3%.",
                    "verified": True,
                    "citations": [{"metric": "revenue_rub", "value": 1850000.0}],
                    "mode": "local",
                },
            )

        if request.method == "GET" and path == "/api/v1/competitors":
            return httpx.Response(
                200,
                json=[
                    {
                        "id": 7,
                        "title": "Конкурент Худи WB",
                        "marketplace": "wb",
                        "url": "demo://wb-hoodie",
                        "target_price_rub": 3100.0,
                        "drop_threshold_pct": 5.0,
                        "last_price_rub": 3050.0,
                        "in_stock": True,
                    }
                ],
            )

        if request.method == "POST" and path == "/api/v1/competitors/7/check":
            return httpx.Response(
                200,
                json={
                    "watch_id": 7,
                    "price_rub": 2990.0,
                    "in_stock": True,
                    "alerts_created": 1,
                    "events": ["target_reached"],
                },
            )

        if request.method == "GET" and path == "/api/v1/alerts":
            return httpx.Response(
                200,
                json=[
                    {
                        "id": 101,
                        "severity": "critical",
                        "category": "stock",
                        "title": "Критический остаток WB-HOODIE-01",
                        "message": "Осталось 4 дня запаса",
                        "is_read": False,
                    }
                ],
            )

        return httpx.Response(404, json={"detail": "Not found"})

    return httpx.MockTransport(handler)


def test_auth_headers_api_key_and_bearer() -> None:
    captured: list[httpx.Request] = []
    transport = _make_mock_transport(captured)

    with OmniMarketClient(base_url="http://test.local", api_key="om_live_secret", transport=transport) as client:
        client.overview(days=14, store_id=1)
    assert captured[-1].headers.get("X-API-Key") == "om_live_secret"
    assert "Authorization" not in captured[-1].headers
    assert captured[-1].url.params["days"] == "14"
    assert captured[-1].url.params["store_id"] == "1"

    with OmniMarketClient(base_url="http://test.local", access_token="jwt-abc", transport=transport) as client:
        client.alerts()
    assert captured[-1].headers.get("Authorization") == "Bearer jwt-abc"
    assert "X-API-Key" not in captured[-1].headers


def test_all_client_methods() -> None:
    captured: list[httpx.Request] = []
    transport = _make_mock_transport(captured)

    with OmniMarketClient(base_url="http://test.local", transport=transport) as client:
        health = client.health()
        assert health.status == "ok"
        assert health.service == "omnimarket-os"

        auth = client.demo_login()
        assert auth.access_token == "jwt-demo-token-123"
        assert client.access_token == "jwt-demo-token-123"

        overview = client.overview(days=30)
        assert overview.kpis.revenue_rub == 1850000.0
        assert len(overview.abc) == 1
        assert overview.abc[0].abc_class == "A"
        assert captured[-1].headers.get("Authorization") == "Bearer jwt-demo-token-123"

        products = client.products(search="Худи")
        assert len(products) == 1
        assert products[0].sku == "WB-HOODIE-01"
        assert captured[-1].url.params["search"] == "Худи"

        econ = client.calc_unit_economics(
            price_rub=3290.0,
            cost_rub=1150.0,
            commission_pct=18.0,
            logistics_rub=140.0,
        )
        assert econ.net_profit_rub == 742.5
        assert econ.margin_pct == 22.57
        assert econ.breakeven_price_rub == 2310.0

        copilot = client.ask_copilot("Какие товары тянут прибыль вниз?", days=30)
        assert copilot.verified is True
        assert len(copilot.citations) == 1

        competitors = client.competitors()
        assert len(competitors) == 1
        assert competitors[0].id == 7

        check = client.check_competitor(7)
        assert check.price_rub == 2990.0
        assert "target_reached" in check.events

        alerts = client.alerts()
        assert len(alerts) == 1
        assert alerts[0].severity == "critical"


def test_error_handling() -> None:
    def error_handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(401, json={"detail": "Invalid API key"})

    transport = httpx.MockTransport(error_handler)
    with OmniMarketClient(base_url="http://test.local", api_key="bad", transport=transport) as client:
        with pytest.raises(OmniMarketAPIError) as exc_info:
            client.overview()
        assert exc_info.value.status_code == 401
        assert "Invalid API key" in exc_info.value.detail


def test_cli_summary_and_ask(capsys: pytest.CaptureFixture[str]) -> None:
    captured: list[httpx.Request] = []
    transport = _make_mock_transport(captured)

    code = run_cli(["summary", "--base-url", "http://test.local", "--demo", "--days", "30"], transport=transport)
    assert code == 0
    out = capsys.readouterr().out
    assert "OmniMarket OS Summary (30 days)" in out
    assert "1 850 000 RUB" in out
    assert "Margin: 22.3%" in out

    code = run_cli(
        ["ask", "Где критические остатки?", "--base-url", "http://test.local", "--api-key", "om_live_1"],
        transport=transport,
    )
    assert code == 0
    out = capsys.readouterr().out
    assert "[VERIFIED]" in out
    assert "revenue_rub" in out
    assert captured[-1].headers.get("X-API-Key") == "om_live_1"
