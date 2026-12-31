import argparse
import asyncio
import hashlib
import json
import logging
import os
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import httpx
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

REPO_ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.db.session import make_engine, make_session_factory  # noqa: E402
from app.models.tables import (  # noqa: E402
    Alert,
    CompetitorSnapshot,
    CompetitorWatch,
    DailyMetric,
    Product,
    Workspace,
)

logger = logging.getLogger("omnimarket.worker")


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


class EventPublisher:
    def __init__(self, redis_url: str | None = None) -> None:
        self.redis_url = (redis_url or os.environ.get("REDIS_URL") or "").strip() or None
        self.memory_events: list[dict[str, Any]] = []
        self._redis_client: Any = None

    async def _get_redis(self) -> Any:
        if not self.redis_url:
            return None
        if self._redis_client is not None:
            return self._redis_client
        try:
            import redis.asyncio as aioredis

            self._redis_client = aioredis.from_url(self.redis_url, decode_responses=True)
            return self._redis_client
        except Exception as exc:
            logger.warning("Redis unavailable, using in-memory fallback: %s", exc)
            self.redis_url = None
            return None

    async def publish(self, channel: str, payload: dict[str, Any]) -> bool:
        record = {"channel": channel, "payload": payload}
        self.memory_events.append(record)
        client = await self._get_redis()
        if client is None:
            return False
        try:
            await client.publish(channel, json.dumps(payload, ensure_ascii=False))
            return True
        except Exception as exc:
            logger.warning("Redis publish failed on %s: %s", channel, exc)
            return False

    async def close(self) -> None:
        if self._redis_client is not None:
            try:
                await self._redis_client.aclose()
            except Exception:
                pass
            self._redis_client = None


def _simulate_demo_quote(watch: CompetitorWatch) -> tuple[float, bool]:
    base_price = watch.last_price_rub or watch.target_price_rub or 2500.0
    seed_bytes = hashlib.sha256(f"{watch.url}:{watch.id}:{date.today().isoformat()}".encode("utf-8")).digest()
    bucket = seed_bytes[0] % 10
    if bucket == 0:
        return round(base_price, 2), False
    if bucket in (1, 2):
        drop_factor = max(0.86, 1.0 - (watch.drop_threshold_pct + 2.0) / 100.0)
        return round(base_price * drop_factor, 2), True
    delta_pct = ((seed_bytes[1] % 9) - 4) / 100.0
    return round(max(100.0, base_price * (1.0 + delta_pct)), 2), True


async def _fetch_competitor_quote(watch: CompetitorWatch) -> tuple[float, bool]:
    try:
        from app.services import competitors as competitors_service

        scraper_cls = getattr(competitors_service, "CompetitorScraper", None)
        if scraper_cls is not None:
            scraper = scraper_cls()
            result = await scraper.scrape(
                watch.url,
                css_selector=watch.css_selector,
                last_price=watch.last_price_rub,
            )
            if hasattr(result, "price_rub") and result.price_rub is not None:
                return float(result.price_rub), bool(getattr(result, "in_stock", True))
    except Exception as exc:
        logger.debug("Falling back from CompetitorScraper for watch %s: %s", watch.id, exc)

    return _simulate_demo_quote(watch)


async def _check_workspace_competitors(
    session: AsyncSession,
    workspace: Workspace,
    publisher: EventPublisher,
    recheck_minutes: int = 30,
) -> tuple[int, int, list[dict[str, Any]]]:
    now = _utcnow()
    cutoff = now - timedelta(minutes=recheck_minutes)
    watches = (
        await session.execute(
            select(CompetitorWatch).where(CompetitorWatch.workspace_id == workspace.id)
        )
    ).scalars().all()

    checked = 0
    alerts_created = 0
    created_payloads: list[dict[str, Any]] = []

    for watch in watches:
        last_checked = _as_utc(watch.last_checked_at)
        if last_checked is not None and recheck_minutes > 0 and last_checked > cutoff:
            continue

        prev_price = watch.last_price_rub
        prev_stock = watch.in_stock
        new_price, in_stock = await _fetch_competitor_quote(watch)

        snapshot = CompetitorSnapshot(
            watch_id=watch.id,
            price_rub=new_price,
            in_stock=in_stock,
            checked_at=now,
        )
        session.add(snapshot)

        watch.last_price_rub = new_price
        watch.in_stock = in_stock
        watch.last_checked_at = now
        checked += 1

        alert_spec: tuple[str, str, str, dict[str, Any]] | None = None
        if prev_stock and not in_stock:
            alert_spec = (
                "warning",
                f"Конкурент вышел из остатков: {watch.title}",
                f"Товар конкурента ({watch.marketplace.upper()}) перешел в статус Out of stock.",
                {"watch_id": watch.id, "event": "out_of_stock", "price_rub": new_price},
            )
        elif prev_price and prev_price > 0:
            drop_pct = ((prev_price - new_price) / prev_price) * 100.0
            if drop_pct >= watch.drop_threshold_pct:
                alert_spec = (
                    "critical",
                    f"Снижение цены конкурента: {watch.title}",
                    f"Цена снизилась на {drop_pct:.1f}% ({prev_price:.0f} -> {new_price:.0f} руб.).",
                    {
                        "watch_id": watch.id,
                        "event": "price_drop",
                        "prev_price_rub": prev_price,
                        "price_rub": new_price,
                        "drop_pct": round(drop_pct, 2),
                    },
                )
        if alert_spec is None and new_price <= watch.target_price_rub:
            alert_spec = (
                "warning",
                f"Достигнута целевая цена конкурента: {watch.title}",
                f"Текущая цена {new_price:.0f} руб. ниже или равна целевой {watch.target_price_rub:.0f} руб.",
                {
                    "watch_id": watch.id,
                    "event": "target_reached",
                    "price_rub": new_price,
                    "target_price_rub": watch.target_price_rub,
                },
            )

        if alert_spec is not None:
            severity, title, message, meta = alert_spec
            alert = Alert(
                workspace_id=workspace.id,
                severity=severity,
                category="competitor",
                title=title,
                message=message,
                is_read=False,
                meta_json=json.dumps(meta, ensure_ascii=False),
                created_at=now,
            )
            session.add(alert)
            alerts_created += 1
            payload = {
                "workspace_id": workspace.id,
                "severity": severity,
                "category": "competitor",
                "title": title,
                "message": message,
                "meta": meta,
            }
            created_payloads.append(payload)
            await publisher.publish(f"omnimarket:alerts:{workspace.id}", payload)

    return checked, alerts_created, created_payloads


async def _scan_workspace_stock(
    session: AsyncSession,
    workspace: Workspace,
    publisher: EventPublisher,
    window_days: int = 14,
) -> tuple[int, list[dict[str, Any]], list[dict[str, Any]]]:
    now = _utcnow()
    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    since_date = date.today() - timedelta(days=window_days)

    products = (
        await session.execute(select(Product).where(Product.workspace_id == workspace.id))
    ).scalars().all()
    if not products:
        return 0, [], []

    sales_rows = (
        await session.execute(
            select(
                DailyMetric.product_id,
                func.sum(DailyMetric.sales_qty),
                func.sum(DailyMetric.orders_qty),
            )
            .where(
                DailyMetric.workspace_id == workspace.id,
                DailyMetric.metric_date >= since_date,
            )
            .group_by(DailyMetric.product_id)
        )
    ).all()
    velocity_by_product: dict[int, float] = {}
    for product_id, total_sales, total_orders in sales_rows:
        units = float(total_sales or 0)
        if units <= 0:
            units = float(total_orders or 0)
        velocity_by_product[int(product_id)] = units / float(max(window_days, 1))

    existing_alerts = (
        await session.execute(
            select(Alert).where(
                Alert.workspace_id == workspace.id,
                Alert.category == "stock",
            )
        )
    ).scalars().all()
    alerted_today_skus: set[str] = set()
    for existing in existing_alerts:
        created_at = _as_utc(existing.created_at)
        if created_at is None or created_at < today_start:
            continue
        try:
            meta = json.loads(existing.meta_json or "{}")
            if isinstance(meta, dict) and meta.get("sku"):
                alerted_today_skus.add(str(meta["sku"]))
        except ValueError:
            pass
        for prod in products:
            if prod.sku in existing.title:
                alerted_today_skus.add(prod.sku)

    alerts_created = 0
    created_payloads: list[dict[str, Any]] = []
    low_stock_skus: list[dict[str, Any]] = []

    for product in products:
        daily_rate = velocity_by_product.get(product.id, 0.0)
        if product.stock_qty <= 0:
            days_left = 0.0
        elif daily_rate > 0:
            days_left = product.stock_qty / daily_rate
        else:
            continue

        if days_left >= product.min_stock_days:
            continue

        low_info = {
            "sku": product.sku,
            "title": product.title,
            "stock_qty": product.stock_qty,
            "days_of_stock_left": round(days_left, 1),
            "min_stock_days": product.min_stock_days,
        }
        low_stock_skus.append(low_info)

        if product.sku in alerted_today_skus:
            continue

        severity = "critical" if days_left < 5.0 else "warning"
        title = f"Критический остаток: {product.sku}"
        message = (
            f"{product.title}: осталось {product.stock_qty} шт. "
            f"(хватит примерно на {days_left:.1f} дн. при минимуме {product.min_stock_days} дн.)."
        )
        meta = {
            "sku": product.sku,
            "product_id": product.id,
            "stock_qty": product.stock_qty,
            "days_of_stock_left": round(days_left, 1),
            "min_stock_days": product.min_stock_days,
        }
        alert = Alert(
            workspace_id=workspace.id,
            severity=severity,
            category="stock",
            title=title,
            message=message,
            is_read=False,
            meta_json=json.dumps(meta, ensure_ascii=False),
            created_at=now,
        )
        session.add(alert)
        alerted_today_skus.add(product.sku)
        alerts_created += 1

        payload = {
            "workspace_id": workspace.id,
            "severity": severity,
            "category": "stock",
            "title": title,
            "message": message,
            "meta": meta,
        }
        created_payloads.append(payload)
        await publisher.publish(f"omnimarket:alerts:{workspace.id}", payload)

    return alerts_created, created_payloads, low_stock_skus


def format_morning_digest(
    workspace_name: str,
    competitors_checked: int,
    new_alerts: list[dict[str, Any]],
    low_stock_skus: list[dict[str, Any]],
) -> str:
    lines = [
        f"Утренний дайджест OmniMarket OS - {workspace_name}",
        f"Проверено конкурентов: {competitors_checked}",
        f"Новых алертов: {len(new_alerts)}",
    ]
    if low_stock_skus:
        lines.append("Товары с риском остатков:")
        for item in low_stock_skus[:5]:
            lines.append(
                f"- {item['sku']} ({item['title']}): {item['stock_qty']} шт., ~{item['days_of_stock_left']} дн."
            )
    else:
        lines.append("Критических остатков не обнаружено.")
    return "\n".join(lines)


async def send_telegram_digest(text: str) -> dict[str, Any]:
    token = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
    chat_id = os.environ.get("TELEGRAM_CHAT_ID", "").strip()
    if not token or not chat_id:
        logger.info("Telegram digest dry-run:\n%s", text)
        return {"sent": False, "dry_run": True}

    url = f"https://api.telegram.org/bot{token}/sendMessage"
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(url, json={"chat_id": chat_id, "text": text})
            return {"sent": resp.status_code == 200, "dry_run": False, "status_code": resp.status_code}
    except Exception as exc:
        logger.warning("Failed to send Telegram digest: %s", exc)
        return {"sent": False, "dry_run": False, "error": str(exc)}


async def run_once(
    db_url: str | None = None,
    redis_url: str | None = None,
    recheck_minutes: int = 0,
    send_digest: bool = False,
) -> dict[str, Any]:
    engine = make_engine(db_url or os.environ.get("DATABASE_URL"))
    session_factory = make_session_factory(engine)
    publisher = EventPublisher(redis_url=redis_url)

    workspaces_checked = 0
    competitors_checked = 0
    alerts_created = 0
    digests: list[str] = []

    try:
        async with session_factory() as session:
            workspaces = (await session.execute(select(Workspace))).scalars().all()
            for workspace in workspaces:
                workspaces_checked += 1
                comp_checked, comp_alerts, comp_payloads = await _check_workspace_competitors(
                    session,
                    workspace,
                    publisher,
                    recheck_minutes=recheck_minutes,
                )
                stock_alerts, stock_payloads, low_stock_skus = await _scan_workspace_stock(
                    session,
                    workspace,
                    publisher,
                )
                competitors_checked += comp_checked
                alerts_created += comp_alerts + stock_alerts

                digest_text = format_morning_digest(
                    workspace_name=workspace.name,
                    competitors_checked=comp_checked,
                    new_alerts=comp_payloads + stock_payloads,
                    low_stock_skus=low_stock_skus,
                )
                digests.append(digest_text)
                if send_digest:
                    await send_telegram_digest(digest_text)

            await session.commit()
    finally:
        await publisher.close()
        await engine.dispose()

    return {
        "workspaces_checked": workspaces_checked,
        "competitors_checked": competitors_checked,
        "alerts_created": alerts_created,
        "events_published": len(publisher.memory_events),
        "digests_formatted": len(digests),
    }


async def run_forever(interval_s: int = 300, db_url: str | None = None) -> None:
    logger.info("OmniMarket worker started (interval=%ss)", interval_s)
    while True:
        try:
            summary = await run_once(db_url=db_url, recheck_minutes=max(1, interval_s // 60))
            logger.info("Worker cycle finished: %s", json.dumps(summary, ensure_ascii=False))
        except asyncio.CancelledError:
            logger.info("OmniMarket worker cancelled, shutting down.")
            raise
        except Exception:
            logger.exception("Worker cycle failed")
        await asyncio.sleep(interval_s)


def main() -> None:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
    )
    parser = argparse.ArgumentParser(description="OmniMarket OS background worker")
    parser.add_argument("--once", action="store_true", help="Run a single check cycle and exit")
    parser.add_argument(
        "--interval",
        type=int,
        default=int(os.environ.get("WORKER_INTERVAL_S", "300")),
        help="Polling interval in seconds for daemon mode",
    )
    parser.add_argument("--db-url", default=None, help="Override DATABASE_URL")
    parser.add_argument("--digest", action="store_true", help="Send/log morning digest")
    args = parser.parse_args()

    if args.once:
        summary = asyncio.run(run_once(db_url=args.db_url, send_digest=args.digest))
        print(json.dumps(summary, ensure_ascii=False))
        return

    try:
        asyncio.run(run_forever(interval_s=args.interval, db_url=args.db_url))
    except KeyboardInterrupt:
        logger.info("Worker stopped by user.")


if __name__ == "__main__":
    main()
