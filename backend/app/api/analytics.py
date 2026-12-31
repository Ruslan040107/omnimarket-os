from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, get_current_auth
from app.db.session import get_db
from app.services.analytics import get_analytics_overview

router = APIRouter(prefix="/api/v1/analytics", tags=["analytics"])


@router.get("/overview")
async def analytics_overview(
    days: int = Query(default=30, ge=1, le=365),
    store_id: int | None = Query(default=None),
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    return await get_analytics_overview(
        session=db,
        workspace_id=auth.workspace_id,
        days=days,
        store_id=store_id,
    )
