import asyncio
import hashlib
import json
import re
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

import httpx
from bs4 import BeautifulSoup
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.tables import Alert, CompetitorSnapshot, CompetitorWatch
from app.services.alerts_hub import alerts_hub, send_telegram_alert, serialize_alert

USER_AGENTS = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0",
)

PRICE_RE = re.compile(r"\d[\d\s\u00a0]*(?:[.,]\d{1,2})?")
OUT_OF_STOCK_HINTS = (
    "outofstock",
    "out of stock",
    "нет в наличии",
    "закончился",
    "распродано",
    "sold out",
)


@dataclass
class ScrapeResult:
    price_rub: float
    in_stock: bool
    source: str


def _parse_price(raw: Any) -> float | None:
    if raw is None:
        return None
    if isinstance(raw, (int, float)):
        val = float(raw)
        return round(val, 2) if val > 0 else None
    text = str(raw).replace("\u00a0", " ").strip()
    match = PRICE_RE.search(text)
    if not match:
        return None
    num_str = match.group(0).replace(" ", "").replace(",", ".")
    try:
        val = float(num_str)
        return round(val, 2) if val > 0 else None
    except ValueError:
        return None


def _detect_stock_from_text(text: str) -> bool:
    lowered = (text or "").lower()
    return not any(hint in lowered for hint in OUT_OF_STOCK_HINTS)


class JsonLdExtractor:
    def extract(self, html: str) -> ScrapeResult | None:
        soup = BeautifulSoup(html, "html.parser")
        scripts = soup.find_all("script", attrs={"type": "application/ld+json"})
        for script in scripts:
            raw = script.string or script.get_text() or ""
            raw = raw.strip()
            if not raw:
                continue
            try:
                data = json.loads(raw)
            except json.JSONDecodeError:
                continue
            items = data if isinstance(data, list) else [data]
            for item in items:
                if not isinstance(item, dict):
                    continue
                graph = item.get("@graph")
                candidates = graph if isinstance(graph, list) else [item]
                for node in candidates:
                    if not isinstance(node, dict):
                        continue
                    offers = node.get("offers")
                    if isinstance(offers, list) and offers:
                        offers = offers[0]
                    if isinstance(offers, dict):
                        price = _parse_price(offers.get("price") or offers.get("lowPrice"))
                        if price is not None:
                            avail = str(offers.get("availability", "InStock"))
                            in_stock = _detect_stock_from_text(avail)
                            return ScrapeResult(
                                price_rub=price,
                                in_stock=in_stock,
                                source="json_ld",
                            )
        return None


class CssSelectorExtractor:
    DEFAULT_SELECTORS = (
        "[itemprop='price']",
        "[data-price]",
        ".price-current",
        ".product-price",
        ".price",
    )

    def extract(self, html: str, css_selector: str | None = None) -> ScrapeResult | None:
        soup = BeautifulSoup(html, "html.parser")
        selectors: list[str] = []
        if css_selector and css_selector.strip():
            selectors.append(css_selector.strip())
        selectors.extend(self.DEFAULT_SELECTORS)

        for sel in selectors:
            el = soup.select_one(sel)
            if not el:
                continue
            raw_val = el.get("content") or el.get("data-price") or el.get_text(" ", strip=True)
            price = _parse_price(raw_val)
            if price is not None:
                body_text = soup.get_text(" ", strip=True)
                in_stock = _detect_stock_from_text(body_text)
                return ScrapeResult(
                    price_rub=price,
                    in_stock=in_stock,
                    source="css_selector",
                )
        return None


class DemoFeedExtractor:
    BASE_CATALOG: dict[str, float] = {
        "wb-hoodie": 3290.0,
        "wb-sneakers": 4890.0,
        "wb-serum": 1190.0,
        "oz-headphones": 3790.0,
        "oz-blender": 2950.0,
        "oz-thermos": 1490.0,
    }

    def extract(
        self,
        url: str,
        last_price: float | None = None,
        step: int = 0,
    ) -> ScrapeResult:
        slug = url.replace("demo://", "").strip("/").lower()
        digest = int(hashlib.sha256(slug.encode("utf-8")).hexdigest()[:8], 16)
        base_price = self.BASE_CATALOG.get(slug)
        if base_price is None:
            base_price = float(990 + (digest % 45) * 100)

        anchor = last_price if (last_price is not None and last_price > 0) else base_price
        pattern = (-0.06, -0.04, 0.03, -0.07, 0.02, -0.02)
        delta_pct = pattern[(digest + step) % len(pattern)]
        new_price = max(190.0, round(anchor * (1.0 + delta_pct), 0))
        in_stock = ((digest + step) % 7) != 0
        return ScrapeResult(
            price_rub=float(new_price),
            in_stock=in_stock,
            source="demo_feed",
        )


class CompetitorScraper:
    def __init__(
        self,
        max_concurrency: int = 5,
        max_retries: int = 3,
        retry_delay: float = 0.25,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._semaphore = asyncio.Semaphore(max_concurrency)
        self._max_retries = max_retries
        self._retry_delay = retry_delay
        self._transport = transport
        self._ua_index = 0
        self._json_ld = JsonLdExtractor()
        self._css = CssSelectorExtractor()
        self._demo = DemoFeedExtractor()

    def _next_ua(self) -> str:
        ua = USER_AGENTS[self._ua_index % len(USER_AGENTS)]
        self._ua_index += 1
        return ua

    async def fetch_html(self, url: str) -> str:
        last_error: Exception | None = None
        async with self._semaphore:
            async with httpx.AsyncClient(
                timeout=10.0,
                follow_redirects=True,
                transport=self._transport,
            ) as client:
                for attempt in range(self._max_retries):
                    headers = {
                        "User-Agent": self._next_ua(),
                        "Accept-Language": "ru-RU,ru;q=0.9,en;q=0.8",
                    }
                    try:
                        resp = await client.get(url, headers=headers)
                        if resp.status_code >= 500:
                            last_error = httpx.HTTPStatusError(
                                f"Server error {resp.status_code}",
                                request=resp.request,
                                response=resp,
                            )
                            if attempt < self._max_retries - 1:
                                await asyncio.sleep(self._retry_delay * (2**attempt))
                                continue
                            raise last_error
                        resp.raise_for_status()
                        return resp.text
                    except (httpx.TransportError, httpx.TimeoutException) as exc:
                        last_error = exc
                        if attempt < self._max_retries - 1:
                            await asyncio.sleep(self._retry_delay * (2**attempt))
                            continue
                        raise
        raise RuntimeError(f"Failed to fetch {url}: {last_error}")

    async def scrape(
        self,
        url: str,
        css_selector: str | None = None,
        last_price: float | None = None,
        step: int = 0,
    ) -> ScrapeResult:
        if url.startswith("demo://"):
            return self._demo.extract(url, last_price=last_price, step=step)

        html = await self.fetch_html(url)
        result = self._json_ld.extract(html)
        if result is not None:
            return result
        result = self._css.extract(html, css_selector=css_selector)
        if result is not None:
            return result
        raise ValueError(f"Could not extract price from {url}")


async def check_competitor_watch(
    session: AsyncSession,
    watch: CompetitorWatch,
    transport: httpx.AsyncBaseTransport | None = None,
    retry_delay: float = 0.1,
) -> dict[str, Any]:
    snap_count_res = await session.execute(
        select(func.count(CompetitorSnapshot.id)).where(
            CompetitorSnapshot.watch_id == watch.id
        )
    )
    step = int(snap_count_res.scalar() or 0)

    scraper = CompetitorScraper(
        max_concurrency=5,
        max_retries=3,
        retry_delay=retry_delay,
        transport=transport,
    )
    scraped = await scraper.scrape(
        watch.url,
        css_selector=watch.css_selector,
        last_price=watch.last_price_rub,
        step=step,
    )

    now = datetime.now(timezone.utc)
    prev_price = watch.last_price_rub
    prev_in_stock = bool(watch.in_stock)

    snapshot = CompetitorSnapshot(
        watch_id=watch.id,
        price_rub=scraped.price_rub,
        in_stock=scraped.in_stock,
        checked_at=now,
    )
    session.add(snapshot)

    watch.last_price_rub = scraped.price_rub
    watch.in_stock = scraped.in_stock
    watch.last_checked_at = now

    events: list[dict[str, Any]] = []
    if prev_price is not None and prev_price > 0 and scraped.price_rub < prev_price:
        drop_pct = round((prev_price - scraped.price_rub) / prev_price * 100.0, 2)
        if drop_pct >= float(watch.drop_threshold_pct or 5.0):
            events.append(
                {
                    "type": "price_drop",
                    "severity": "critical",
                    "title": f"Демпинг конкурента: {watch.title}",
                    "message": (
                        f"Цена снизилась на {drop_pct:.1f}% "
                        f"(с {prev_price:.0f} ₽ до {scraped.price_rub:.0f} ₽)."
                    ),
                    "meta": {
                        "watch_id": watch.id,
                        "event": "price_drop",
                        "prev_price_rub": prev_price,
                        "new_price_rub": scraped.price_rub,
                        "drop_pct": drop_pct,
                    },
                }
            )

    if watch.target_price_rub is not None and scraped.price_rub <= float(watch.target_price_rub):
        events.append(
            {
                "type": "target_reached",
                "severity": "warning",
                "title": f"Достигнута целевая цена: {watch.title}",
                "message": (
                    f"Текущая цена {scraped.price_rub:.0f} ₽ не выше целевого порога "
                    f"{float(watch.target_price_rub):.0f} ₽."
                ),
                "meta": {
                    "watch_id": watch.id,
                    "event": "target_reached",
                    "new_price_rub": scraped.price_rub,
                    "target_price_rub": float(watch.target_price_rub),
                },
            }
        )

    if prev_in_stock and not scraped.in_stock:
        events.append(
            {
                "type": "out_of_stock",
                "severity": "warning",
                "title": f"Конкурент обнулил остатки: {watch.title}",
                "message": "Товар конкурента исчез из наличия - окно для повышения цены или усиления рекламы.",
                "meta": {
                    "watch_id": watch.id,
                    "event": "out_of_stock",
                    "new_price_rub": scraped.price_rub,
                },
            }
        )
    elif (not prev_in_stock) and scraped.in_stock:
        events.append(
            {
                "type": "back_in_stock",
                "severity": "info",
                "title": f"Конкурент вернулся в наличие: {watch.title}",
                "message": f"Товар снова доступен к заказу по цене {scraped.price_rub:.0f} ₽.",
                "meta": {
                    "watch_id": watch.id,
                    "event": "back_in_stock",
                    "new_price_rub": scraped.price_rub,
                },
            }
        )

    created_alerts: list[Alert] = []
    for ev in events:
        alert = Alert(
            workspace_id=watch.workspace_id,
            severity=ev["severity"],
            category="competitor",
            title=ev["title"],
            message=ev["message"],
            is_read=False,
            meta_json=json.dumps(ev["meta"], ensure_ascii=False),
            created_at=now,
        )
        session.add(alert)
        created_alerts.append(alert)

    await session.commit()
    await session.refresh(snapshot)
    await session.refresh(watch)

    serialized_alerts: list[dict[str, Any]] = []
    for alert in created_alerts:
        await session.refresh(alert)
        alert_dict = serialize_alert(alert)
        serialized_alerts.append(alert_dict)
        await alerts_hub.broadcast(watch.workspace_id, alert_dict)
        if alert.severity in ("critical", "warning"):
            await send_telegram_alert(alert.title, alert.message, severity=alert.severity)

    snapshot_dict = {
        "id": snapshot.id,
        "watch_id": snapshot.watch_id,
        "price_rub": round(float(snapshot.price_rub), 2),
        "in_stock": bool(snapshot.in_stock),
        "checked_at": snapshot.checked_at.isoformat() if snapshot.checked_at else None,
    }
    watch_dict = {
        "id": watch.id,
        "workspace_id": watch.workspace_id,
        "product_id": watch.product_id,
        "title": watch.title,
        "marketplace": watch.marketplace,
        "url": watch.url,
        "css_selector": watch.css_selector,
        "target_price_rub": round(float(watch.target_price_rub), 2),
        "drop_threshold_pct": round(float(watch.drop_threshold_pct), 2),
        "last_price_rub": round(float(watch.last_price_rub), 2)
        if watch.last_price_rub is not None
        else None,
        "in_stock": bool(watch.in_stock),
        "last_checked_at": watch.last_checked_at.isoformat()
        if watch.last_checked_at
        else None,
        "created_at": watch.created_at.isoformat() if watch.created_at else None,
    }

    return {
        "watch_id": watch.id,
        "price_rub": snapshot_dict["price_rub"],
        "in_stock": snapshot_dict["in_stock"],
        "source": scraped.source,
        "checked_at": snapshot_dict["checked_at"],
        "events": [ev["type"] for ev in events],
        "alerts_created": len(serialized_alerts),
        "alerts": serialized_alerts,
        "triggered_alerts": serialized_alerts,
        "snapshot": snapshot_dict,
        "watch": watch_dict,
    }
