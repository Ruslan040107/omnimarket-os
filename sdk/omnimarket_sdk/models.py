from typing import Any

from pydantic import BaseModel, ConfigDict, Field


class SdkModel(BaseModel):
    model_config = ConfigDict(extra="allow")


class HealthResponse(SdkModel):
    status: str
    service: str = "omnimarket-os"
    version: str = "1.0.0"


class UserInfo(SdkModel):
    id: int | str | None = None
    email: str = ""
    full_name: str = ""


class WorkspaceInfo(SdkModel):
    id: int | str | None = None
    name: str = ""
    plan: str = "free"
    tax_system: str = "usn6"


class AuthResponse(SdkModel):
    access_token: str
    token_type: str = "bearer"
    user: UserInfo | None = None
    workspace: WorkspaceInfo | None = None
    role: str = "owner"


class OverviewKpis(SdkModel):
    revenue_rub: float = 0.0
    net_profit_rub: float = 0.0
    margin_pct: float = 0.0
    drr_pct: float = 0.0
    orders_qty: int = 0
    sales_qty: int = 0
    returns_qty: int = 0
    low_stock_count: int = 0
    unread_alerts_count: int = 0


class DailySeriesPoint(SdkModel):
    date: str
    revenue_rub: float = 0.0
    net_profit_rub: float = 0.0
    ad_spend_rub: float = 0.0
    orders_qty: int = 0


class AbcProductRow(SdkModel):
    sku: str
    title: str
    marketplace: str = ""
    revenue_rub: float = 0.0
    net_profit_rub: float = 0.0
    margin_pct: float = 0.0
    share_pct: float = 0.0
    abc_class: str = "C"
    stock_qty: int = 0
    days_of_stock_left: float = 0.0
    restock_qty: int = 0


class StoreBreakdownItem(SdkModel):
    store_id: int | str | None = None
    name: str = ""
    marketplace: str = ""
    revenue_rub: float = 0.0
    net_profit_rub: float = 0.0
    orders_qty: int = 0


class OverviewResponse(SdkModel):
    days: int = 30
    kpis: OverviewKpis
    series: list[DailySeriesPoint] = Field(default_factory=list)
    abc: list[AbcProductRow] = Field(default_factory=list)
    store_breakdown: list[StoreBreakdownItem] = Field(default_factory=list)


class ProductItem(SdkModel):
    id: int | str
    store_id: int | str | None = None
    sku: str
    title: str
    category: str = ""
    marketplace: str = ""
    price_rub: float = 0.0
    cost_rub: float = 0.0
    commission_pct: float = 0.0
    logistics_rub: float = 0.0
    storage_rub_day: float = 0.0
    buyout_pct: float = 82.0
    stock_qty: int = 0
    min_stock_days: int = 14


class UnitEconResult(SdkModel):
    net_profit_rub: float
    margin_pct: float
    roi_pct: float
    breakeven_price_rub: float
    breakdown: dict[str, Any] = Field(default_factory=dict)


class CopilotCitation(SdkModel):
    metric: str
    value: Any
    sku: str | None = None


class CopilotResponse(SdkModel):
    session_id: int | str | None = None
    question: str
    answer: str
    verified: bool = False
    citations: list[CopilotCitation] = Field(default_factory=list)
    mode: str = "local"


class CompetitorWatchItem(SdkModel):
    id: int | str
    product_id: int | str | None = None
    title: str
    marketplace: str = ""
    url: str = ""
    target_price_rub: float | None = None
    drop_threshold_pct: float | None = None
    last_price_rub: float | None = None
    in_stock: bool = True
    last_checked_at: str | None = None


class CompetitorCheckResult(SdkModel):
    watch_id: int | str | None = None
    price_rub: float | None = None
    in_stock: bool | None = None
    checked_at: str | None = None
    alerts_created: int | None = None
    events: list[str] = Field(default_factory=list)


class AlertItem(SdkModel):
    id: int | str
    severity: str = "info"
    category: str = "sync"
    title: str
    message: str = ""
    is_read: bool = False
    created_at: str | None = None
