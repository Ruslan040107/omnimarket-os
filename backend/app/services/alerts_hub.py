import json
import logging
import os
from collections import defaultdict
from typing import Any

import httpx
from fastapi import WebSocket

from app.core.config import get_settings

logger = logging.getLogger("omnimarket.alerts_hub")


class AlertsHub:
    def __init__(self) -> None:
        self._connections: dict[str, set[WebSocket]] = defaultdict(set)

    async def connect(self, workspace_id: Any, websocket: WebSocket) -> None:
        await websocket.accept()
        self._connections[str(workspace_id)].add(websocket)

    def disconnect(self, workspace_id: Any, websocket: WebSocket) -> None:
        key = str(workspace_id)
        conns = self._connections.get(key)
        if not conns:
            return
        conns.discard(websocket)
        if not conns:
            self._connections.pop(key, None)

    def active_count(self, workspace_id: Any) -> int:
        return len(self._connections.get(str(workspace_id), set()))

    async def broadcast(self, workspace_id: Any, alert_dict: dict[str, Any]) -> int:
        key = str(workspace_id)
        conns = list(self._connections.get(key, set()))
        if not conns:
            return 0
        sent = 0
        stale: list[WebSocket] = []
        payload = {"type": "alert", "data": alert_dict}
        for ws in conns:
            try:
                await ws.send_json(payload)
                sent += 1
            except Exception:
                stale.append(ws)
        for ws in stale:
            self.disconnect(key, ws)
        return sent


alerts_hub = AlertsHub()


def serialize_alert(alert: Any) -> dict[str, Any]:
    parsed_meta: dict[str, Any] = {}
    raw_meta = getattr(alert, "meta_json", None)
    if raw_meta:
        try:
            loaded = json.loads(raw_meta)
            if isinstance(loaded, dict):
                parsed_meta = loaded
        except (TypeError, ValueError):
            parsed_meta = {}
    return {
        "id": alert.id,
        "workspace_id": alert.workspace_id,
        "severity": alert.severity,
        "category": alert.category,
        "title": alert.title,
        "message": alert.message,
        "is_read": bool(alert.is_read),
        "meta": parsed_meta,
        "meta_json": alert.meta_json,
        "created_at": alert.created_at.isoformat() if alert.created_at else None,
    }


async def send_telegram_alert(
    title: str,
    message: str,
    severity: str = "info",
    transport: httpx.AsyncBaseTransport | None = None,
) -> dict[str, Any]:
    settings = get_settings()
    token = (os.getenv("TELEGRAM_BOT_TOKEN") or settings.telegram_bot_token or "").strip()
    chat_id = (os.getenv("TELEGRAM_CHAT_ID") or settings.telegram_chat_id or "").strip()
    prefix = {
        "critical": "[КРИТИЧНО]",
        "warning": "[ВНИМАНИЕ]",
        "info": "[ИНФО]",
    }.get(severity, "[ИНФО]")
    text = f"{prefix} {title}\n{message}"

    if not token or not chat_id:
        logger.info("Telegram dry-run alert: %s", text)
        return {"sent": False, "dry_run": True, "text": text}

    url = f"https://api.telegram.org/bot{token}/sendMessage"
    try:
        async with httpx.AsyncClient(timeout=8.0, transport=transport) as client:
            resp = await client.post(
                url,
                json={"chat_id": chat_id, "text": text},
            )
            ok = resp.status_code == 200
            return {
                "sent": ok,
                "dry_run": False,
                "status_code": resp.status_code,
            }
    except Exception as exc:
        logger.warning("Telegram send failed: %s", exc)
        return {"sent": False, "dry_run": False, "error": str(exc)}
