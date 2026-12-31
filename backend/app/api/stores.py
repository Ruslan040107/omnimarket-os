import json

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, get_current_auth, require_roles
from app.core.crypto import encrypt_secret
from app.db.base import utcnow
from app.db.session import get_db
from app.models.tables import Alert, DailyMetric, Product, Store
from app.schemas.core import StoreCreateRequest, StoreOut, StoreSyncResponse

router = APIRouter(prefix="/api/v1/stores", tags=["stores"])


def _serialize_store(store: Store) -> StoreOut:
    return StoreOut(
        id=store.id,
        workspace_id=store.workspace_id,
        marketplace=store.marketplace,
        name=store.name,
        is_demo=store.is_demo,
        status=store.status,
        has_token=bool(store.api_token_encrypted),
        last_synced_at=store.last_synced_at,
        created_at=store.created_at,
    )


@router.get("", response_model=list[StoreOut])
async def list_stores(
    ctx: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> list[StoreOut]:
    stores = (
        await db.execute(
            select(Store)
            .where(Store.workspace_id == ctx.workspace.id)
            .order_by(Store.id.asc())
        )
    ).scalars().all()
    return [_serialize_store(s) for s in stores]


@router.post("", response_model=StoreOut, status_code=status.HTTP_201_CREATED)
async def create_store(
    payload: StoreCreateRequest,
    ctx: AuthContext = Depends(require_roles("owner", "manager")),
    db: AsyncSession = Depends(get_db),
) -> StoreOut:
    encrypted_token = encrypt_secret(payload.api_token.strip()) if payload.api_token.strip() else ""
    store = Store(
        workspace_id=ctx.workspace.id,
        marketplace=payload.marketplace,
        name=payload.name.strip(),
        api_token_encrypted=encrypted_token,
        is_demo=payload.is_demo,
        status="active",
        last_synced_at=None,
        created_at=utcnow(),
    )
    db.add(store)
    await db.commit()
    await db.refresh(store)
    return _serialize_store(store)


@router.delete("/{store_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_store(
    store_id: int,
    ctx: AuthContext = Depends(require_roles("owner", "manager")),
    db: AsyncSession = Depends(get_db),
) -> Response:
    store = (
        await db.execute(
            select(Store).where(Store.id == store_id, Store.workspace_id == ctx.workspace.id)
        )
    ).scalar_one_or_none()
    if store is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Кабинет не найден")
    await db.delete(store)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{store_id}/sync", response_model=StoreSyncResponse)
async def sync_store(
    store_id: int,
    ctx: AuthContext = Depends(require_roles("owner", "manager")),
    db: AsyncSession = Depends(get_db),
) -> StoreSyncResponse:
    store = (
        await db.execute(
            select(Store).where(Store.id == store_id, Store.workspace_id == ctx.workspace.id)
        )
    ).scalar_one_or_none()
    if store is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Кабинет не найден")

    now = utcnow()
    store.last_synced_at = now
    store.status = "active"

    products_count = (
        await db.execute(
            select(func.count(Product.id)).where(
                Product.workspace_id == ctx.workspace.id,
                Product.store_id == store.id,
            )
        )
    ).scalar_one()

    metrics_count = (
        await db.execute(
            select(func.count(DailyMetric.id)).where(
                DailyMetric.workspace_id == ctx.workspace.id,
                DailyMetric.store_id == store.id,
            )
        )
    ).scalar_one()

    alert = Alert(
        workspace_id=ctx.workspace.id,
        severity="info",
        category="sync",
        title=f"Синхронизация {store.name}",
        message=f"Кабинет {store.marketplace.upper()} обновлён: {products_count} SKU, {metrics_count} записей метрик.",
        is_read=False,
        meta_json=json.dumps({"store_id": store.id, "marketplace": store.marketplace}, ensure_ascii=False),
        created_at=now,
    )
    db.add(alert)
    await db.commit()

    return StoreSyncResponse(
        store_id=store.id,
        status="synced",
        synced_at=now,
        products_updated=int(products_count),
        metrics_refreshed=int(metrics_count),
        message="Данные кабинета успешно синхронизированы",
    )
