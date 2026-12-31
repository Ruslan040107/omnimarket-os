from typing import Any

TAX_RATES_REVENUE = {
    "usn6": 0.06,
    "npd4": 0.04,
}


def calculate_unit_economics(
    price_rub: float,
    cost_rub: float,
    commission_pct: float,
    logistics_rub: float,
    storage_rub_day: float = 1.5,
    storage_days: int = 30,
    buyout_pct: float = 82.0,
    ad_drr_pct: float = 8.0,
    tax_system: str = "usn6",
    return_logistics_rub: float = 50.0,
) -> dict[str, Any]:
    price = max(float(price_rub), 0.0)
    cost = max(float(cost_rub), 0.0)
    commission_rate = max(float(commission_pct), 0.0) / 100.0
    ad_rate = max(float(ad_drr_pct), 0.0) / 100.0
    logistics = max(float(logistics_rub), 0.0)
    return_logistics = max(float(return_logistics_rub), 0.0)
    storage = max(float(storage_rub_day), 0.0) * max(int(storage_days), 0)
    buyout_rate = max(0.01, min(1.0, float(buyout_pct) / 100.0))

    tax_key = (tax_system or "usn6").strip().lower()
    if tax_key not in ("usn6", "npd4", "usn15"):
        tax_key = "usn6"

    effective_logistics = logistics + (1.0 - buyout_rate) * return_logistics
    commission_rub = price * commission_rate
    ad_spend_rub = price * ad_rate
    profit_before_tax = (
        price
        - cost
        - commission_rub
        - effective_logistics
        - storage
        - ad_spend_rub
    )

    if tax_key in TAX_RATES_REVENUE:
        tax_rate_rev = TAX_RATES_REVENUE[tax_key]
        tax_rub = price * tax_rate_rev
    else:
        tax_rate_rev = 0.0
        tax_rub = max(profit_before_tax, 0.0) * 0.15

    net_profit = profit_before_tax - tax_rub
    margin_pct = (net_profit / price * 100.0) if price > 0 else 0.0
    roi_pct = (net_profit / cost * 100.0) if cost > 0 else 0.0

    fixed_costs = cost + effective_logistics + storage
    variable_rate = commission_rate + ad_rate + tax_rate_rev
    if variable_rate < 1.0:
        breakeven_price = fixed_costs / (1.0 - variable_rate)
    else:
        breakeven_price = 0.0

    total_costs = cost + commission_rub + effective_logistics + storage + ad_spend_rub + tax_rub

    return {
        "price_rub": round(price, 2),
        "cost_rub": round(cost, 2),
        "commission_rub": round(commission_rub, 2),
        "effective_logistics_rub": round(effective_logistics, 2),
        "storage_rub": round(storage, 2),
        "ad_spend_rub": round(ad_spend_rub, 2),
        "tax_rub": round(tax_rub, 2),
        "total_costs_rub": round(total_costs, 2),
        "tax_system": tax_key,
        "profit_before_tax_rub": round(profit_before_tax, 2),
        "net_profit_rub": round(net_profit, 2),
        "margin_pct": round(margin_pct, 2),
        "roi_pct": round(roi_pct, 2),
        "breakeven_price_rub": round(breakeven_price, 2),
        "breakdown": {
            "cogs_rub": round(cost, 2),
            "commission_rub": round(commission_rub, 2),
            "logistics_rub": round(effective_logistics, 2),
            "storage_rub": round(storage, 2),
            "ad_spend_rub": round(ad_spend_rub, 2),
            "tax_rub": round(tax_rub, 2),
            "net_profit_rub": round(net_profit, 2),
        },
    }
