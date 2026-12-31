from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect, status
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, get_current_auth
from app.core.security import decode_token
from app.db.session import get_db
from app.models.tables import Alert
from app.services.alerts_hub import alerts_hub, serialize_alert

router = APIRouter(prefix="/api/v1", tags=["alerts"])


@router.get("/alerts")
async def list_alerts_endpoint(
    unread_only: bool = Query(default=False),
    limit: int = Query(default=50, ge=1, le=200),
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    stmt = (
        select(Alert)
        .where(Alert.workspace_id == auth.workspace_id)
        .order_by(Alert.created_at.desc(), Alert.id.desc())
        .limit(limit)
    )
    if unread_only:
        stmt = stmt.where(Alert.is_read.is_(False))
    alerts = list((await db.execute(stmt)).scalars().all())
    return [serialize_alert(a) for a in alerts]


@router.post("/alerts/{alert_id}/read")
async def mark_alert_read_endpoint(
    alert_id: int,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    alert = (
        await db.execute(
            select(Alert).where(
                Alert.id == alert_id,
                Alert.workspace_id == auth.workspace_id,
            )
        )
    ).scalar_one_or_none()
    if alert is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Алерт не найден",
        )
    alert.is_read = True
    await db.commit()
    await db.refresh(alert)
    return serialize_alert(alert)


@router.post("/alerts/read-all")
async def mark_all_alerts_read_endpoint(
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    result = await db.execute(
        update(Alert)
        .where(
            Alert.workspace_id == auth.workspace_id,
            Alert.is_read.is_(False),
        )
        .values(is_read=True)
    )
    await db.commit()
    count = int(result.rowcount or 0)
    return {"ok": True, "updated": count, "updated_count": count}


@router.websocket("/ws/alerts")
async def alerts_websocket(
    websocket: WebSocket,
    token: str | None = Query(default=None),
) -> None:
    if not token:
        await websocket.close(code=4401)
        return
    try:
        payload = decode_token(token)
        workspace_id = int(payload["wid"])
    except (ValueError, KeyError, TypeError):
        await websocket.close(code=4401)
        return

    await alerts_hub.connect(workspace_id, websocket)
    try:
        await websocket.send_json({"type": "connected", "workspace_id": workspace_id})
        while True:
            msg = await websocket.receive_text()
            if msg.strip().lower() == "ping":
                await websocket.send_json({"type": "pong"})
    except WebSocketDisconnect:
        alerts_hub.disconnect(workspace_id, websocket)
    except Exception:
        alerts_hub.disconnect(workspace_id, websocket)
