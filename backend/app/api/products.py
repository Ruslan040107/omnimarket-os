from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, get_current_auth
from app.db.base import utcnow
from app.db.session import get_db
from app.models.tables import Product, Store
from app.services.analytics import apply_pricelist_import, get_analytics_overview
from app.services.unit_econ import calculate_unit_economics

router = APIRouter(prefix="/api/v1/products", tags=["products"])


class ProductCreateRequest(BaseModel):
    store_id: int | None = None
    sku: str = Field(..., min_length=1, max_length=100)
    title: str = Field(..., min_length=1, max_length=255)
    category: str = Field(default="Общее", max_length=120)
    marketplace: str = Field(default="wb", max_length=32)
    price_rub: float = Field(..., gt=0)
    cost_rub: float = Field(..., ge=0)
    commission_pct: float = Field(default=15.0, ge=0, le=90)
    logistics_rub: float = Field(default=95.0, ge=0)
    storage_rub_day: float = Field(default=1.5, ge=0)
    buyout_pct: float = Field(default=82.0, gt=0, le=100)
    stock_qty: int = Field(default=0, ge=0)
    min_stock_days: int = Field(default=14, ge=1, le=180)


class ProductUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    category: str | None = Field(default=None, max_length=120)
    price_rub: float | None = Field(default=None, gt=0)
    cost_rub: float | None = Field(default=None, ge=0)
    commission_pct: float | None = Field(default=None, ge=0, le=90)
    logistics_rub: float | None = Field(default=None, ge=0)
    storage_rub_day: float | None = Field(default=None, ge=0)
    buyout_pct: float | None = Field(default=None, gt=0, le=100)
    stock_qty: int | None = Field(default=None, ge=0)
    min_stock_days: int | None = Field(default=None, ge=1, le=180)


class UnitEconCalcRequest(BaseModel):
    price_rub: float = Field(..., ge=0)
    cost_rub: float = Field(..., ge=0)
    commission_pct: float = Field(default=15.0, ge=0, le=95)
    logistics_rub: float = Field(default=95.0, ge=0)
    storage_rub_day: float = Field(default=1.5, ge=0)
    storage_days: int = Field(default=30, ge=0, le=365)
    buyout_pct: float = Field(default=82.0, gt=0, le=100)
    ad_drr_pct: float = Field(default=8.0, ge=0, le=95)
    tax_system: str = Field(default="usn6")
    return_logistics_rub: float = Field(default=50.0, ge=0)


def _serialize_product(
    product: Product,
    abc_meta: dict[str, Any] | None = None,
) -> dict[str, Any]:
    data: dict[str, Any] = {
        "id": product.id,
        "workspace_id": product.workspace_id,
        "store_id": product.store_id,
        "sku": product.sku,
        "title": product.title,
        "category": product.category,
        "marketplace": product.marketplace,
        "price_rub": round(float(product.price_rub), 2),
        "cost_rub": round(float(product.cost_rub), 2),
        "commission_pct": round(float(product.commission_pct), 2),
        "logistics_rub": round(float(product.logistics_rub), 2),
        "storage_rub_day": round(float(product.storage_rub_day), 2),
        "buyout_pct": round(float(product.buyout_pct), 2),
        "stock_qty": int(product.stock_qty),
        "min_stock_days": int(product.min_stock_days),
        "created_at": product.created_at.isoformat() if product.created_at else None,
        "updated_at": product.updated_at.isoformat() if product.updated_at else None,
    }
    if abc_meta is not None:
        data.update(
            {
                "abc_class": abc_meta["abc_class"],
                "revenue_rub": abc_meta["revenue_rub"],
                "net_profit_rub": abc_meta["net_profit_rub"],
                "margin_pct": abc_meta["margin_pct"],
                "drr_pct": abc_meta["drr_pct"],
                "days_of_stock_left": abc_meta["days_of_stock_left"],
                "restock_qty": abc_meta["restock_qty"],
            }
        )
    return data


@router.get("")
async def list_products(
    store_id: int | None = Query(default=None),
    search: str | None = Query(default=None),
    marketplace: str | None = Query(default=None),
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    stmt = (
        select(Product)
        .where(Product.workspace_id == auth.workspace_id)
        .order_by(Product.id.asc())
    )
    if store_id is not None:
        stmt = stmt.where(Product.store_id == store_id)
    if marketplace:
        stmt = stmt.where(Product.marketplace == marketplace.strip().lower())

    products = list((await db.execute(stmt)).scalars().all())
    if search and search.strip():
        needle = search.strip().lower()
        products = [
            p
            for p in products
            if needle in p.sku.lower()
            or needle in p.title.lower()
            or needle in (p.category or "").lower()
        ]

    overview = await get_analytics_overview(
        session=db,
        workspace_id=auth.workspace_id,
        days=30,
        store_id=store_id,
    )
    abc_by_id = {row["product_id"]: row for row in overview["abc"]}
    return [_serialize_product(p, abc_by_id.get(p.id)) for p in products]


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_product(
    body: ProductCreateRequest,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    store: Store | None = None
    if body.store_id is not None:
        store = (
            await db.execute(
                select(Store).where(
                    Store.id == body.store_id,
                    Store.workspace_id == auth.workspace_id,
                )
            )
        ).scalar_one_or_none()
        if store is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Магазин не найден в рабочем пространстве",
            )
    else:
        store = (
            await db.execute(
                select(Store)
                .where(Store.workspace_id == auth.workspace_id)
                .order_by(Store.id.asc())
                .limit(1)
            )
        ).scalar_one_or_none()
        if store is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Сначала подключите хотя бы один кабинет WB или Ozon",
            )

    now = utcnow()
    product = Product(
        workspace_id=auth.workspace_id,
        store_id=store.id,
        sku=body.sku.strip(),
        title=body.title.strip(),
        category=body.category.strip() or "Общее",
        marketplace=(body.marketplace or store.marketplace).strip().lower(),
        price_rub=body.price_rub,
        cost_rub=body.cost_rub,
        commission_pct=body.commission_pct,
        logistics_rub=body.logistics_rub,
        storage_rub_day=body.storage_rub_day,
        buyout_pct=body.buyout_pct,
        stock_qty=body.stock_qty,
        min_stock_days=body.min_stock_days,
        created_at=now,
        updated_at=now,
    )
    db.add(product)
    await db.commit()
    await db.refresh(product)
    return _serialize_product(product)


@router.patch("/{product_id}")
async def update_product(
    product_id: int,
    body: ProductUpdateRequest,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    product = (
        await db.execute(
            select(Product).where(
                Product.id == product_id,
                Product.workspace_id == auth.workspace_id,
            )
        )
    ).scalar_one_or_none()
    if product is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Товар не найден",
        )

    updates = body.model_dump(exclude_unset=True)
    for field, value in updates.items():
        setattr(product, field, value)
    product.updated_at = utcnow()

    await db.commit()
    await db.refresh(product)
    return _serialize_product(product)


@router.post("/unit-economics/calc")
async def calc_unit_economics_endpoint(
    body: UnitEconCalcRequest,
    auth: AuthContext = Depends(get_current_auth),
) -> dict[str, Any]:
    return calculate_unit_economics(
        price_rub=body.price_rub,
        cost_rub=body.cost_rub,
        commission_pct=body.commission_pct,
        logistics_rub=body.logistics_rub,
        storage_rub_day=body.storage_rub_day,
        storage_days=body.storage_days,
        buyout_pct=body.buyout_pct,
        ad_drr_pct=body.ad_drr_pct,
        tax_system=body.tax_system,
        return_logistics_rub=body.return_logistics_rub,
    )


@router.post("/import-pricelist")
async def import_pricelist_endpoint(
    request: Request,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    content_type = (request.headers.get("content-type") or "").lower()
    raw_text = ""

    if "multipart/form-data" in content_type:
        form = await request.form()
        uploaded = form.get("file")
        if uploaded is not None and hasattr(uploaded, "read"):
            raw_bytes = await uploaded.read()
            raw_text = raw_bytes.decode("utf-8-sig", errors="replace")
        else:
            raw_text = str(form.get("csv_text") or form.get("text") or "")
    elif "application/json" in content_type:
        payload = await request.json()
        if isinstance(payload, dict):
            raw_text = str(payload.get("csv_text") or payload.get("text") or payload.get("csv") or "")
        elif isinstance(payload, str):
            raw_text = payload
    else:
        raw_bytes = await request.body()
        raw_text = raw_bytes.decode("utf-8-sig", errors="replace")

    if not raw_text.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Передайте непустой CSV-прайс (csv_text или файл)",
        )

    return await apply_pricelist_import(
        session=db,
        workspace_id=auth.workspace_id,
        raw_text=raw_text,
    )
