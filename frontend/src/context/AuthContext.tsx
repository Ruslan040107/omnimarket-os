import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, getStoredToken, setStoredToken } from "../lib/api";
import { connectAlertsSocket } from "../lib/ws";
import type { AlertItem, AuthResponse, User, Workspace, WorkspaceRole } from "../lib/types";

export interface ToastNotice {
  id: string;
  severity: "info" | "warning" | "critical" | "success";
  title: string;
  message: string;
}

interface AuthContextValue {
  token: string | null;
  user: User | null;
  workspace: Workspace | null;
  role: WorkspaceRole | null;
  loading: boolean;
  wsConnected: boolean;
  alerts: AlertItem[];
  unreadCount: number;
  toasts: ToastNotice[];
  login: (email: string, password: string) => Promise<void>;
  register: (payload: {
    email: string;
    password: string;
    full_name: string;
    workspace_name?: string;
  }) => Promise<void>;
  loginDemo: () => Promise<void>;
  logout: () => void;
  refreshMe: () => Promise<void>;
  refreshAlerts: () => Promise<void>;
  markAlertRead: (alertId: number) => Promise<void>;
  markAllAlertsRead: () => Promise<void>;
  pushToast: (toast: Omit<ToastNotice, "id">) => void;
  dismissToast: (id: string) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState<string | null>(() => getStoredToken());
  const [user, setUser] = useState<User | null>(null);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [role, setRole] = useState<WorkspaceRole | null>(null);
  const [loading, setLoading] = useState<boolean>(() => Boolean(getStoredToken()));
  const [wsConnected, setWsConnected] = useState<boolean>(false);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [toasts, setToasts] = useState<ToastNotice[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastNotice, "id">) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [{ ...toast, id }, ...prev].slice(0, 5));
      window.setTimeout(() => {
        dismissToast(id);
      }, 6000);
    },
    [dismissToast]
  );

  const applyAuth = useCallback((data: AuthResponse) => {
    setStoredToken(data.access_token);
    setToken(data.access_token);
    setUser(data.user);
    setWorkspace(data.workspace);
    setRole(data.role);
  }, []);

  const logout = useCallback(() => {
    setStoredToken(null);
    setToken(null);
    setUser(null);
    setWorkspace(null);
    setRole(null);
    setAlerts([]);
    setWsConnected(false);
  }, []);

  const refreshMe = useCallback(async () => {
    const current = getStoredToken();
    if (!current) {
      setLoading(false);
      return;
    }
    try {
      const me = await api.me();
      setUser(me.user);
      setWorkspace(me.workspace);
      setRole(me.role);
    } catch {
      logout();
    } finally {
      setLoading(false);
    }
  }, [logout]);

  const refreshAlerts = useCallback(async () => {
    if (!getStoredToken()) return;
    try {
      const list = await api.getAlerts();
      setAlerts(list);
    } catch {
      // ignore alert fetch errors on initial load
    }
  }, []);

  useEffect(() => {
    if (token) {
      void refreshMe();
    } else {
      setLoading(false);
    }
  }, [token, refreshMe]);

  useEffect(() => {
    if (!token || !user) return;
    void refreshAlerts();

    const handle = connectAlertsSocket(
      token,
      (incoming) => {
        setAlerts((prev) => {
          const exists = prev.some((item) => item.id === incoming.id);
          if (exists) {
            return prev.map((item) => (item.id === incoming.id ? incoming : item));
          }
          return [incoming, ...prev].slice(0, 50);
        });
        pushToast({
          severity: incoming.severity,
          title: incoming.title,
          message: incoming.message,
        });
      },
      setWsConnected
    );

    return () => {
      handle.close();
    };
  }, [token, user, refreshAlerts, pushToast]);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await api.login(email, password);
      applyAuth(res);
    },
    [applyAuth]
  );

  const register = useCallback(
    async (payload: {
      email: string;
      password: string;
      full_name: string;
      workspace_name?: string;
    }) => {
      const res = await api.register(payload);
      applyAuth(res);
    },
    [applyAuth]
  );

  const loginDemo = useCallback(async () => {
    const res = await api.demoLogin();
    applyAuth(res);
  }, [applyAuth]);

  const markAlertRead = useCallback(async (alertId: number) => {
    try {
      await api.markAlertRead(alertId);
      setAlerts((prev) =>
        prev.map((a) => (a.id === alertId ? { ...a, is_read: true } : a))
      );
    } catch {
      // ignore
    }
  }, []);

  const markAllAlertsRead = useCallback(async () => {
    try {
      await api.markAllAlertsRead();
      setAlerts((prev) => prev.map((a) => ({ ...a, is_read: true })));
    } catch {
      // ignore
    }
  }, []);

  const unreadCount = alerts.filter((a) => !a.is_read).length;

  return (
    <AuthContext.Provider
      value={{
        token,
        user,
        workspace,
        role,
        loading,
        wsConnected,
        alerts,
        unreadCount,
        toasts,
        login,
        register,
        loginDemo,
        logout,
        refreshMe,
        refreshAlerts,
        markAlertRead,
        markAllAlertsRead,
        pushToast,
        dismissToast,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
