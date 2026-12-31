import csv
import io
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.tables import Alert, DailyMetric, Product, Store


async def get_analytics_overview(
    session: AsyncSession,
    workspace_id: int,
    days: int = 30,
    store_id: int | None = None,
) -> dict[str, Any]:
    window_days = max(1, min(int(days), 365))

    max_date_stmt = select(func.max(DailyMetric.metric_date)).where(
        DailyMetric.workspace_id == workspace_id
    )
    if store_id is not None:
        max_date_stmt = max_date_stmt.where(DailyMetric.store_id == store_id)
    max_date_res = await session.execute(max_date_stmt)
    end_date = max_date_res.scalar() or date.today()
    start_date = end_date - timedelta(days=window_days - 1)

    metrics_stmt = select(DailyMetric).where(
        DailyMetric.workspace_id == workspace_id,
        DailyMetric.metric_date >= start_date,
        DailyMetric.metric_date <= end_date,
    )
    if store_id is not None:
        metrics_stmt = metrics_stmt.where(DailyMetric.store_id == store_id)
    metrics_res = await session.execute(metrics_stmt)
    metrics = list(metrics_res.scalars().all())

    products_stmt = select(Product).where(Product.workspace_id == workspace_id)
    if store_id is not None:
        products_stmt = products_stmt.where(Product.store_id == store_id)
    products_res = await session.execute(products_stmt)
    products = list(products_res.scalars().all())

    stores_stmt = select(Store).where(Store.workspace_id == workspace_id)
    if store_id is not None:
        stores_stmt = stores_stmt.where(Store.id == store_id)
    stores_res = await session.execute(stores_stmt)
    stores = list(stores_res.scalars().all())

    unread_stmt = select(func.count(Alert.id)).where(
        Alert.workspace_id == workspace_id,
        Alert.is_read.is_(False),
    )
    unread_alerts_count = int((await session.execute(unread_stmt)).scalar() or 0)

    total_revenue = 0.0
    total_profit = 0.0
    total_ad_spend = 0.0
    total_orders = 0
    total_sales = 0
    total_returns = 0

    daily_map: dict[date, dict[str, Any]] = {}
    product_agg: dict[int, dict[str, float]] = defaultdict(
        lambda: {
            "revenue_rub": 0.0,
            "net_profit_rub": 0.0,
            "ad_spend_rub": 0.0,
            "orders_qty": 0.0,
            "sales_qty": 0.0,
            "returns_qty": 0.0,
        }
    )
    store_agg: dict[int, dict[str, float]] = defaultdict(
        lambda: {
            "revenue_rub": 0.0,
            "net_profit_rub": 0.0,
            "ad_spend_rub": 0.0,
            "orders_qty": 0.0,
            "sales_qty": 0.0,
        }
    )

    for m in metrics:
        rev = float(m.revenue_rub or 0.0)
        prof = float(m.net_profit_rub or 0.0)
        ad = float(m.ad_spend_rub or 0.0)
        orders = int(m.orders_qty or 0)
        sales = int(m.sales_qty or 0)
        returns = int(m.returns_qty or 0)

        total_revenue += rev
        total_profit += prof
        total_ad_spend += ad
        total_orders += orders
        total_sales += sales
        total_returns += returns

        bucket = daily_map.setdefault(
            m.metric_date,
            {
                "date": m.metric_date.isoformat(),
                "revenue_rub": 0.0,
                "net_profit_rub": 0.0,
                "ad_spend_rub": 0.0,
                "orders_qty": 0,
            },
        )
        bucket["revenue_rub"] += rev
        bucket["net_profit_rub"] += prof
        bucket["ad_spend_rub"] += ad
        bucket["orders_qty"] += orders

        p_agg = product_agg[m.product_id]
        p_agg["revenue_rub"] += rev
        p_agg["net_profit_rub"] += prof
        p_agg["ad_spend_rub"] += ad
        p_agg["orders_qty"] += orders
        p_agg["sales_qty"] += sales
        p_agg["returns_qty"] += returns

        s_agg = store_agg[m.store_id]
        s_agg["revenue_rub"] += rev
        s_agg["net_profit_rub"] += prof
        s_agg["ad_spend_rub"] += ad
        s_agg["orders_qty"] += orders
        s_agg["sales_qty"] += sales

    series = [
        {
            "date": daily_map[d]["date"],
            "revenue_rub": round(daily_map[d]["revenue_rub"], 2),
            "net_profit_rub": round(daily_map[d]["net_profit_rub"], 2),
            "ad_spend_rub": round(daily_map[d]["ad_spend_rub"], 2),
            "orders_qty": int(daily_map[d]["orders_qty"]),
        }
        for d in sorted(daily_map.keys())
    ]

    effective_days = max(len(daily_map), 1)
    sorted_products = sorted(
        products,
        key=lambda p: product_agg[p.id]["revenue_rub"],
        reverse=True,
    )

    abc_rows: list[dict[str, Any]] = []
    cum_share = 0.0
    low_stock_count = 0

    for p in sorted_products:
        agg = product_agg[p.id]
        rev = agg["revenue_rub"]
        prof = agg["net_profit_rub"]
        ad = agg["ad_spend_rub"]
        sales = agg["sales_qty"]
        orders = agg["orders_qty"]

        share_pct = (rev / total_revenue * 100.0) if total_revenue > 0 else 0.0
        if total_revenue <= 0 or rev <= 0:
            abc_class = "C"
        elif cum_share < 80.0:
            abc_class = "A"
        elif cum_share < 95.0:
            abc_class = "B"
        else:
            abc_class = "C"
        cum_share += share_pct

        avg_daily_sales = sales / effective_days if sales > 0 else (orders / effective_days)
        if avg_daily_sales > 0:
            days_left = round(float(p.stock_qty) / avg_daily_sales, 1)
        else:
            days_left = 999.0 if p.stock_qty > 0 else 0.0

        min_days = int(p.min_stock_days or 10)
        if days_left < min_days:
            low_stock_count += 1
            target_days = max(min_days * 2, 21)
            needed = int(round(avg_daily_sales * target_days - p.stock_qty))
            restock_qty = max(0, needed)
        else:
            restock_qty = 0

        abc_rows.append(
            {
                "product_id": p.id,
                "sku": p.sku,
                "title": p.title,
                "marketplace": p.marketplace,
                "revenue_rub": round(rev, 2),
                "net_profit_rub": round(prof, 2),
                "ad_spend_rub": round(ad, 2),
                "drr_pct": round((ad / rev * 100.0), 2) if rev > 0 else 0.0,
                "margin_pct": round((prof / rev * 100.0), 2) if rev > 0 else 0.0,
                "share_pct": round(share_pct, 2),
                "abc_class": abc_class,
                "stock_qty": int(p.stock_qty),
                "min_stock_days": min_days,
                "days_of_stock_left": days_left,
                "restock_qty": restock_qty,
            }
        )

    store_sku_counts: dict[int, int] = defaultdict(int)
    for p in products:
        store_sku_counts[p.store_id] += 1

    store_breakdown: list[dict[str, Any]] = []
    for st in stores:
        agg = store_agg[st.id]
        rev = agg["revenue_rub"]
        prof = agg["net_profit_rub"]
        ad = agg["ad_spend_rub"]
        store_breakdown.append(
            {
                "store_id": st.id,
                "name": st.name,
                "marketplace": st.marketplace,
                "revenue_rub": round(rev, 2),
                "net_profit_rub": round(prof, 2),
                "margin_pct": round((prof / rev * 100.0), 2) if rev > 0 else 0.0,
                "ad_spend_rub": round(ad, 2),
                "drr_pct": round((ad / rev * 100.0), 2) if rev > 0 else 0.0,
                "orders_qty": int(agg["orders_qty"]),
                "sales_qty": int(agg["sales_qty"]),
                "sku_count": store_sku_counts[st.id],
            }
        )

    margin_pct = (total_profit / total_revenue * 100.0) if total_revenue > 0 else 0.0
    drr_pct = (total_ad_spend / total_revenue * 100.0) if total_revenue > 0 else 0.0

    return {
        "days": window_days,
        "kpis": {
            "revenue_rub": round(total_revenue, 2),
            "net_profit_rub": round(total_profit, 2),
            "margin_pct": round(margin_pct, 2),
            "drr_pct": round(drr_pct, 2),
            "orders_qty": total_orders,
            "sales_qty": total_sales,
            "returns_qty": total_returns,
            "low_stock_count": low_stock_count,
            "unread_alerts_count": unread_alerts_count,
        },
        "series": series,
        "abc": abc_rows,
        "store_breakdown": store_breakdown,
    }


def _parse_cost_value(raw: str) -> float | None:
    cleaned = (
        (raw or "")
        .replace("\u00a0", "")
        .replace(" ", "")
        .replace("₽", "")
        .replace("руб.", "")
        .replace("руб", "")
        .replace(",", ".")
        .strip()
    )
    if not cleaned:
        return None
    try:
        val = float(cleaned)
        return round(val, 2) if val >= 0 else None
    except ValueError:
        return None


def parse_pricelist_csv(raw_text: str) -> list[dict[str, Any]]:
    text = (raw_text or "").lstrip("\ufeff").strip()
    if not text:
        return []

    first_line = text.splitlines()[0]
    delimiter = ";" if first_line.count(";") >= first_line.count(",") and ";" in first_line else ","
    reader = csv.reader(io.StringIO(text), delimiter=delimiter)
    rows = [r for r in reader if any(cell.strip() for cell in r)]
    if not rows:
        return []

    header_candidates = [c.strip().lower() for c in rows[0]]
    sku_idx = 0
    title_idx: int | None = None
    cost_idx = 1
    start_row = 0

    header_tokens = {
        "sku",
        "артикул",
        "title",
        "название",
        "наименование",
        "cost",
        "cost_rub",
        "себестоимость",
        "цена",
        "price",
    }
    if any(tok in header_tokens for tok in header_candidates):
        start_row = 1
        sku_idx = -1
        cost_idx = -1
        for i, col in enumerate(header_candidates):
            if col in ("sku", "артикул"):
                sku_idx = i
            elif col in ("title", "название", "наименование"):
                title_idx = i
            elif col in ("cost_rub", "cost", "себестоимость", "цена", "price"):
                cost_idx = i
        if sku_idx == -1 and title_idx is None:
            sku_idx = 0
        if cost_idx == -1:
            cost_idx = 1

    parsed: list[dict[str, Any]] = []
    for row in rows[start_row:]:
        sku_val = row[sku_idx].strip() if 0 <= sku_idx < len(row) else ""
        title_val = (
            row[title_idx].strip()
            if (title_idx is not None and 0 <= title_idx < len(row))
            else ""
        )
        cost_raw = row[cost_idx].strip() if 0 <= cost_idx < len(row) else ""
        cost_val = _parse_cost_value(cost_raw)
        if not sku_val and not title_val:
            continue
        parsed.append(
            {
                "sku": sku_val,
                "title": title_val,
                "cost_rub": cost_val,
                "raw": delimiter.join(row),
            }
        )
    return parsed


async def apply_pricelist_import(
    session: AsyncSession,
    workspace_id: int,
    raw_text: str,
) -> dict[str, Any]:
    parsed = parse_pricelist_csv(raw_text)
    products_res = await session.execute(
        select(Product).where(Product.workspace_id == workspace_id)
    )
    products = list(products_res.scalars().all())
    by_sku = {p.sku.strip().lower(): p for p in products}
    by_title = {p.title.strip().lower(): p for p in products}

    changes: list[dict[str, Any]] = []
    unmatched_rows: list[str] = []
    now = datetime.now(timezone.utc)

    for item in parsed:
        cost_val = item["cost_rub"]
        if cost_val is None:
            unmatched_rows.append(item["raw"])
            continue
        product = None
        if item["sku"]:
            product = by_sku.get(item["sku"].lower())
        if product is None and item["title"]:
            product = by_title.get(item["title"].lower())
        if product is None and item["sku"]:
            product = by_title.get(item["sku"].lower())

        if product is None:
            unmatched_rows.append(item["sku"] or item["title"] or item["raw"])
            continue

        old_cost = round(float(product.cost_rub or 0.0), 2)
        new_cost = round(float(cost_val), 2)
        delta_pct = (
            round((new_cost - old_cost) / old_cost * 100.0, 2)
            if old_cost > 0
            else 0.0
        )
        product.cost_rub = new_cost
        product.updated_at = now
        changes.append(
            {
                "product_id": product.id,
                "sku": product.sku,
                "title": product.title,
                "old_cost": old_cost,
                "new_cost": new_cost,
                "delta_pct": delta_pct,
            }
        )

    await session.commit()

    return {
        "updated_count": len(changes),
        "unmatched_rows": unmatched_rows,
        "changes": changes,
    }
