from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, get_current_auth
from app.db.base import utcnow
from app.db.session import get_db
from app.models.tables import CompetitorSnapshot, CompetitorWatch
from app.services.competitors import check_competitor_watch

router = APIRouter(prefix="/api/v1/competitors", tags=["competitors"])


class CompetitorCreateRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=255)
    marketplace: str = Field(default="wb", max_length=32)
    url: str = Field(..., min_length=4, max_length=500)
    target_price_rub: float | None = Field(default=None, gt=0)
    drop_threshold_pct: float = Field(default=5.0, ge=0.5, le=90.0)
    product_id: int | None = None
    css_selector: str | None = Field(default=None, max_length=255)
    last_price_rub: float | None = Field(default=None, gt=0)


def _serialize_snapshot(snap: CompetitorSnapshot) -> dict[str, Any]:
    return {
        "id": snap.id,
        "watch_id": snap.watch_id,
        "price_rub": round(float(snap.price_rub), 2),
        "in_stock": bool(snap.in_stock),
        "checked_at": snap.checked_at.isoformat() if snap.checked_at else None,
    }


def _serialize_watch(
    watch: CompetitorWatch,
    snapshots: list[CompetitorSnapshot] | None = None,
) -> dict[str, Any]:
    data: dict[str, Any] = {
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
    if snapshots is not None:
        data["snapshots"] = [_serialize_snapshot(s) for s in snapshots]
    return data


@router.get("")
async def list_competitors(
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    watches = list(
        (
            await db.execute(
                select(CompetitorWatch)
                .where(CompetitorWatch.workspace_id == auth.workspace_id)
                .order_by(CompetitorWatch.id.asc())
            )
        )
        .scalars()
        .all()
    )
    if not watches:
        return []

    watch_ids = [w.id for w in watches]
    snaps = list(
        (
            await db.execute(
                select(CompetitorSnapshot)
                .where(CompetitorSnapshot.watch_id.in_(watch_ids))
                .order_by(CompetitorSnapshot.checked_at.asc())
            )
        )
        .scalars()
        .all()
    )
    snaps_by_watch: dict[int, list[CompetitorSnapshot]] = {wid: [] for wid in watch_ids}
    for s in snaps:
        snaps_by_watch[s.watch_id].append(s)

    return [_serialize_watch(w, snaps_by_watch[w.id][-14:]) for w in watches]


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_competitor(
    body: CompetitorCreateRequest,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    now = utcnow()
    resolved_target = (
        body.target_price_rub
        if body.target_price_rub is not None
        else (body.last_price_rub or 1990.0)
    )
    watch = CompetitorWatch(
        workspace_id=auth.workspace_id,
        product_id=body.product_id,
        title=body.title.strip(),
        marketplace=body.marketplace.strip().lower() or "wb",
        url=body.url.strip(),
        css_selector=body.css_selector.strip() if body.css_selector else None,
        target_price_rub=resolved_target,
        drop_threshold_pct=body.drop_threshold_pct,
        last_price_rub=body.last_price_rub,
        in_stock=True,
        last_checked_at=None,
        created_at=now,
    )
    db.add(watch)
    await db.commit()
    await db.refresh(watch)
    return _serialize_watch(watch, [])


@router.delete("/{watch_id}")
async def delete_competitor(
    watch_id: int,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    watch = (
        await db.execute(
            select(CompetitorWatch).where(
                CompetitorWatch.id == watch_id,
                CompetitorWatch.workspace_id == auth.workspace_id,
            )
        )
    ).scalar_one_or_none()
    if watch is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Отслеживаемый конкурент не найден",
        )
    await db.delete(watch)
    await db.commit()
    return {"deleted": True, "id": watch_id}


@router.post("/{watch_id}/check")
async def check_competitor_endpoint(
    watch_id: int,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    watch = (
        await db.execute(
            select(CompetitorWatch).where(
                CompetitorWatch.id == watch_id,
                CompetitorWatch.workspace_id == auth.workspace_id,
            )
        )
    ).scalar_one_or_none()
    if watch is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Отслеживаемый конкурент не найден",
        )
    try:
        result = await check_competitor_watch(db, watch)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Не удалось получить цену конкурента: {exc}",
        ) from exc

    return result


@router.get("/{watch_id}/history")
async def competitor_history(
    watch_id: int,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    watch = (
        await db.execute(
            select(CompetitorWatch).where(
                CompetitorWatch.id == watch_id,
                CompetitorWatch.workspace_id == auth.workspace_id,
            )
        )
    ).scalar_one_or_none()
    if watch is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Отслеживаемый конкурент не найден",
        )
    snaps = list(
        (
            await db.execute(
                select(CompetitorSnapshot)
                .where(CompetitorSnapshot.watch_id == watch.id)
                .order_by(CompetitorSnapshot.checked_at.asc())
            )
        )
        .scalars()
        .all()
    )
    return [_serialize_snapshot(s) for s in snaps]
