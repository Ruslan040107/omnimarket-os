import React, { useState } from "react";
import {
  BarChart3,
  Bell,
  Calculator,
  CreditCard,
  FileSpreadsheet,
  LogOut,
  Menu,
  Moon,
  Radar,
  Sparkles,
  Store,
  Sun,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import type { NavTab } from "../lib/types";
import { planLabel, roleLabel } from "../lib/format";

interface AppShellProps {
  activeTab: NavTab;
  onNavigate: (tab: NavTab) => void;
  children: React.ReactNode;
}

interface NavItem {
  id: NavTab;
  label: string;
  shortDesc: string;
  icon: typeof BarChart3;
}

const NAV_ITEMS: NavItem[] = [
  {
    id: "overview",
    label: "Сводка и P&L",
    shortDesc: "Выручка, прибыль, ABC",
    icon: BarChart3,
  },
  {
    id: "sku",
    label: "SKU и Юнит-экономика",
    shortDesc: "Маржа, ROI, дозаказ",
    icon: Calculator,
  },
  {
    id: "competitors",
    label: "Радар конкурентов",
    shortDesc: "Цены, демпинг, стоки",
    icon: Radar,
  },
  {
    id: "ai",
    label: "ИИ-аналитик и Отзывы",
    shortDesc: "Copilot, SEO, ответы",
    icon: Sparkles,
  },
  {
    id: "pricelists",
    label: "Прайс-листы CSV",
    shortDesc: "Импорт себестоимости",
    icon: FileSpreadsheet,
  },
  {
    id: "stores",
    label: "Кабинеты и Команда",
    shortDesc: "WB/Ozon API, роли",
    icon: Store,
  },
  {
    id: "billing",
    label: "Биллинг и API-ключи",
    shortDesc: "СБП, тарифы, SDK",
    icon: CreditCard,
  },
];

export default function AppShell({ activeTab, onNavigate, children }: AppShellProps) {
  const { user, workspace, role, unreadCount, wsConnected, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);

  const currentNav = NAV_ITEMS.find((n) => n.id === activeTab) ?? NAV_ITEMS[0];

  const handleSelect = (tab: NavTab) => {
    onNavigate(tab);
    setMobileOpen(false);
  };

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-white dark:bg-slate-900">
      <div>
        {/* Brand */}
        <div className="flex h-16 items-center justify-between border-b border-slate-200/90 px-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#1f6b53] font-bold text-white shadow-xs">
              OM
            </div>
            <div className="leading-tight">
              <div className="text-sm font-bold tracking-tight text-slate-900 dark:text-white">
                OmniMarket OS
              </div>
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                WB &amp; Ozon Analytics
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 lg:hidden dark:hover:bg-slate-800"
            aria-label="Закрыть меню"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Workspace card */}
        <div className="border-b border-slate-200/80 px-4 py-3 dark:border-slate-800">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
              {workspace?.name ?? "Рабочее пространство"}
            </p>
            <span className="shrink-0 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#1f6b53] uppercase dark:bg-emerald-950/70 dark:text-emerald-400">
              {planLabel(workspace?.plan ?? "free")}
            </span>
          </div>
          <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
            Роль: {roleLabel(role ?? "owner")}
          </p>
        </div>

        {/* Navigation */}
        <nav className="space-y-1 p-3" aria-label="Основная навигация">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                className={`group flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition ${
                  active
                    ? "bg-[#1f6b53] text-white shadow-xs dark:bg-emerald-600/20 dark:text-emerald-300 dark:ring-1 dark:ring-emerald-500/40"
                    : "text-slate-700 hover:bg-stone-100 dark:text-slate-300 dark:hover:bg-slate-800/80"
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    active
                      ? "text-white dark:text-emerald-400"
                      : "text-slate-400 group-hover:text-slate-600 dark:text-slate-500 dark:group-hover:text-slate-300"
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{item.label}</div>
                  <div
                    className={`truncate text-[11px] ${
                      active
                        ? "text-emerald-100/90 dark:text-emerald-400/80"
                        : "text-slate-400 dark:text-slate-500"
                    }`}
                  >
                    {item.shortDesc}
                  </div>
                </div>
              </button>
            );
          })}
        </nav>
      </div>

      {/* User footer */}
      <div className="border-t border-slate-200/90 p-3 dark:border-slate-800">
        <div className="flex items-center justify-between gap-2 rounded-lg bg-stone-50 px-3 py-2 dark:bg-slate-800/60">
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
              {user?.full_name}
            </div>
            <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              {user?.email}
            </div>
          </div>
          <button
            type="button"
            onClick={logout}
            title="Выйти"
            className="rounded-md p-1.5 text-slate-400 transition hover:bg-slate-200/70 hover:text-rose-600 dark:hover:bg-slate-700 dark:hover:text-rose-400"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-stone-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Desktop sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-slate-200/90 lg:block dark:border-slate-800">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative z-10 w-72 max-w-[85vw] border-r border-slate-200 shadow-xl dark:border-slate-800">
            {sidebarContent}
          </div>
        </div>
      ) : null}

      {/* Main area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200/90 bg-white/90 px-4 backdrop-blur-md lg:px-6 dark:border-slate-800 dark:bg-slate-900/90">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 lg:hidden dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              aria-label="Открыть меню"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-base font-semibold text-slate-900 dark:text-white">
                {currentNav.label}
              </h1>
              <p className="hidden truncate text-xs text-slate-500 sm:block dark:text-slate-400">
                {currentNav.shortDesc}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Live WS badge */}
            <div
              className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium sm:inline-flex ${
                wsConnected
                  ? "border-emerald-200 bg-emerald-50 text-[#1f6b53] dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-400"
                  : "border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-400"
              }`}
              title={wsConnected ? "WebSocket алертов подключен" : "WebSocket переподключается"}
            >
              {wsConnected ? (
                <Wifi className="h-3.5 w-3.5" />
              ) : (
                <WifiOff className="h-3.5 w-3.5" />
              )}
              <span>{wsConnected ? "Live" : "Offline"}</span>
            </div>

            {/* Alerts button */}
            <button
              type="button"
              onClick={() => handleSelect("overview")}
              className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              title="Алерты"
              aria-label="Перейти к алертам"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 ? (
                <span className="tabular-nums absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                  {unreadCount > 9 ? "9+" : unreadCount}
                </span>
              ) : null}
            </button>

            {/* Theme toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              title={theme === "dark" ? "Светлая тема" : "Темная тема"}
              aria-label="Переключить тему"
            >
              {theme === "dark" ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 lg:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
