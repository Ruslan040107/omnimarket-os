import type { AlertItem } from "./types";

export interface AlertsSocketHandle {
  close: () => void;
}

export function connectAlertsSocket(
  token: string,
  onAlert: (alert: AlertItem) => void,
  onStatusChange?: (connected: boolean) => void
): AlertsSocketHandle {
  let ws: WebSocket | null = null;
  let closed = false;
  let reconnectTimer: number | null = null;
  let attempt = 0;

  const connect = () => {
    if (closed) return;
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const url = `${protocol}//${window.location.host}/api/v1/ws/alerts?token=${encodeURIComponent(token)}`;

    try {
      ws = new WebSocket(url);
    } catch {
      scheduleReconnect();
      return;
    }

    ws.onopen = () => {
      attempt = 0;
      onStatusChange?.(true);
    };

    ws.onmessage = (event) => {
      try {
        const parsed = JSON.parse(event.data);
        if (parsed && typeof parsed === "object") {
          const item: AlertItem | null =
            parsed.type === "alert" && parsed.data
              ? parsed.data
              : "title" in parsed && "message" in parsed
                ? (parsed as AlertItem)
                : null;
          if (item) {
            onAlert(item);
          }
        }
      } catch {
        // ignore non-JSON heartbeat frames
      }
    };

    ws.onerror = () => {
      onStatusChange?.(false);
    };

    ws.onclose = () => {
      onStatusChange?.(false);
      if (!closed) {
        scheduleReconnect();
      }
    };
  };

  const scheduleReconnect = () => {
    if (closed) return;
    attempt = Math.min(attempt + 1, 6);
    const delay = Math.min(1000 * Math.pow(2, attempt), 30000);
    reconnectTimer = window.setTimeout(connect, delay);
  };

  connect();

  return {
    close: () => {
      closed = true;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      if (ws) {
        ws.close();
        ws = null;
      }
    },
  };
}
