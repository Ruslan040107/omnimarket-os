import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  CheckCheck,
  Flame,
  Percent,
  RefreshCw,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { api, ApiError } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import type {
  AbcClass,
  AnalyticsOverviewResponse,
  NavTab,
  StoreItem,
} from "../lib/types";
import {
  formatDateTime,
  formatDecimal,
  formatNumber,
  formatPercent,
  formatRub,
  marketplaceLabel,
} from "../lib/format";
import KpiCard from "../components/KpiCard";
import PnlChart from "../components/PnlChart";

interface OverviewPageProps {
  onNavigate?: (tab: NavTab) => void;
}

const PERIOD_OPTIONS = [7, 30, 60] as const;

export default function OverviewPage({ onNavigate }: OverviewPageProps) {
  const { alerts, wsConnected, markAlertRead, markAllAlertsRead, refreshAlerts } = useAuth();
  const [days, setDays] = useState<number>(30);
  const [storeFilter, setStoreFilter] = useState<number | null>(null);
  const [stores, setStores] = useState<StoreItem[]>([]);
  const [data, setData] = useState<AnalyticsOverviewResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [overviewRes, storesRes] = await Promise.all([
        api.getOverview({ days, store_id: storeFilter }),
        api.getStores().catch(() => [] as StoreItem[]),
      ]);
      setData(overviewRes);
      setStores(storesRes);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Не удалось загрузить аналитику");
    } finally {
      setLoading(false);
    }
  }, [days, storeFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const kpis = data?.kpis;
  const unreadAlerts = alerts.filter((a) => !a.is_read).length;

  const abcBadgeClass = (cls: AbcClass) => {
    if (cls === "A") {
      return "bg-emerald-50 text-[#1f6b53] ring-1 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-400 dark:ring-emerald-900";
    }
    if (cls === "B") {
      return "bg-amber-50 text-amber-700 ring-1 ring-amber-200 dark:bg-amber-950/60 dark:text-amber-400 dark:ring-amber-900";
    }
    return "bg-slate-100 text-slate-600 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-700";
  };

  const severityBadge = (severity: string) => {
    if (severity === "critical") {
      return "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-900";
    }
    if (severity === "warning") {
      return "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-900";
    }
    return "bg-slate-50 text-slate-600 border-slate-200 dark:bg-slate-800/70 dark:text-slate-300 dark:border-slate-700";
  };

  return (
    <div className="space-y-6">
      {/* Top filters bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200/90 bg-white p-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-900">
        {/* Store filter */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setStoreFilter(null)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              storeFilter === null
                ? "bg-[#1f6b53] text-white dark:bg-emerald-600"
                : "bg-stone-100 text-slate-700 hover:bg-stone-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            }`}
          >
            Все кабинеты
          </button>
          {stores.map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => setStoreFilter(st.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                storeFilter === st.id
                  ? "bg-[#1f6b53] text-white dark:bg-emerald-600"
                  : "bg-stone-100 text-slate-700 hover:bg-stone-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              }`}
            >
              {st.marketplace === "wb" ? "WB" : "Ozon"} - {st.name}
            </button>
          ))}
        </div>

        {/* Period & Refresh */}
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg bg-stone-100 p-0.5 dark:bg-slate-800">
            {PERIOD_OPTIONS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setDays(p)}
                className={`tabular-nums rounded-md px-3 py-1 text-xs font-semibold transition ${
                  days === p
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                }`}
              >
                {p} дней
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              void loadData();
              void refreshAlerts();
            }}
            disabled={loading}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            title="Обновить данные"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      ) : null}

      {/* 5 KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <KpiCard
          label="Выручка"
          value={kpis ? formatRub(kpis.revenue_rub) : "-"}
          sublabel={kpis ? `Заказов: ${formatNumber(kpis.orders_qty)} шт.` : "Загрузка..."}
          badge={`${days} дн.`}
          icon={Wallet}
        />
        <KpiCard
          label="Чистая прибыль"
          value={kpis ? formatRub(kpis.net_profit_rub) : "-"}
          sublabel={kpis ? `Выкупов: ${formatNumber(kpis.sales_qty)} шт.` : "После всех расходов"}
          tone={kpis && kpis.net_profit_rub < 0 ? "danger" : "positive"}
          icon={TrendingUp}
        />
        <KpiCard
          label="Маржинальность"
          value={kpis ? formatPercent(kpis.margin_pct) : "-"}
          sublabel="Чистая прибыль / Выручка"
          tone={
            kpis
              ? kpis.margin_pct >= 18
                ? "positive"
                : kpis.margin_pct >= 10
                  ? "warning"
                  : "danger"
              : "default"
          }
          icon={Percent}
        />
        <KpiCard
          label="ДРР (Реклама)"
          value={kpis ? formatPercent(kpis.drr_pct) : "-"}
          sublabel="Доля рекламных расходов"
          tone={
            kpis
              ? kpis.drr_pct > 15
                ? "danger"
                : kpis.drr_pct > 10
                  ? "warning"
                  : "default"
              : "default"
          }
          icon={Flame}
        />
        <KpiCard
          label="Риск остатков"
          value={kpis ? `${kpis.low_stock_count} SKU` : "-"}
          sublabel="Запас менее порога дозаказа"
          badge={kpis && kpis.low_stock_count > 0 ? "Требует дозаказ" : "В норме"}
          tone={kpis && kpis.low_stock_count > 0 ? "warning" : "positive"}
          icon={AlertTriangle}
        />
      </div>

      {/* Main Chart + Live Alerts */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {/* P&L Chart */}
        <div className="rounded-xl border border-slate-200/90 bg-white p-5 xl:col-span-2 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Динамика P&amp;L: Выручка и Чистая прибыль
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Посуточный срез с учетом логистики, комиссии, рекламы и налогов
              </p>
            </div>
            {data?.store_breakdown && data.store_breakdown.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {data.store_breakdown.map((sb) => (
                  <div
                    key={sb.store_id}
                    className="tabular-nums rounded-lg border border-slate-200 bg-stone-50 px-2.5 py-1 text-[11px] dark:border-slate-800 dark:bg-slate-950"
                  >
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                      {marketplaceLabel(sb.marketplace)}:
                    </span>{" "}
                    <span className="text-[#1f6b53] dark:text-emerald-400">
                      {formatRub(sb.net_profit_rub)}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          {loading && !data ? (
            <div className="flex h-64 items-center justify-center text-sm text-slate-400">
              Загрузка графика...
            </div>
          ) : (
            <PnlChart series={data?.series ?? []} />
          )}
        </div>

        {/* Live Alerts Feed */}
        <div className="flex flex-col rounded-xl border border-slate-200/90 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-[#1f6b53] dark:text-emerald-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Живая лента алертов
              </h2>
              <span
                className={`h-2 w-2 rounded-full ${
                  wsConnected ? "bg-emerald-500" : "bg-slate-300 dark:bg-slate-600"
                }`}
                title={wsConnected ? "WebSocket активен" : "Ожидание WebSocket"}
              />
            </div>

            {unreadAlerts > 0 ? (
              <button
                type="button"
                onClick={() => void markAllAlertsRead()}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[#1f6b53] transition hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/60"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Прочитать все
              </button>
            ) : null}
          </div>

          <div className="max-h-72 flex-1 space-y-2.5 overflow-y-auto pr-1">
            {alerts.length === 0 ? (
              <div className="flex h-40 items-center justify-center text-center text-xs text-slate-500 dark:text-slate-400">
                Пока нет активных алертов
              </div>
            ) : (
              alerts.slice(0, 12).map((al) => (
                <div
                  key={al.id}
                  onClick={() => {
                    if (!al.is_read) void markAlertRead(al.id);
                  }}
                  className={`cursor-pointer rounded-lg border p-3 transition ${
                    al.is_read
                      ? "border-slate-200/70 bg-stone-50/50 opacity-75 dark:border-slate-800 dark:bg-slate-950/40"
                      : "border-slate-200 bg-white shadow-2xs hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800/70"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span
                      className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${severityBadge(
                        al.severity
                      )}`}
                    >
                      {al.category}
                    </span>
                    <span className="tabular-nums text-[10px] text-slate-400">
                      {formatDateTime(al.created_at)}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {al.title}
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {al.message}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* ABC Analysis Table */}
      <div className="rounded-xl border border-slate-200/90 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 px-5 py-4 dark:border-slate-800">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              ABC-анализ ассортимента и прогноз остатков
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Ранжирование SKU по вкладу в выручку с расчетом дней до обнуления склада
            </p>
          </div>
          {onNavigate ? (
            <button
              type="button"
              onClick={() => onNavigate("sku")}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-stone-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <span>Калькулятор юнит-экономики</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200/80 bg-stone-50/70 text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                <th className="px-4 py-3">ABC</th>
                <th className="px-4 py-3">SKU / Товар</th>
                <th className="px-4 py-3">Площадка</th>
                <th className="px-4 py-3 text-right">Выручка</th>
                <th className="px-4 py-3 text-right">Чистая прибыль</th>
                <th className="px-4 py-3 text-right">Маржа</th>
                <th className="px-4 py-3 text-right">Доля</th>
                <th className="px-4 py-3 text-right">Остаток</th>
                <th className="px-4 py-3 text-right">Дней запаса</th>
                <th className="px-4 py-3 text-right">Дозаказ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800/80">
              {(data?.abc ?? []).map((row) => {
                const lowStock = row.days_of_stock_left < 10;
                return (
                  <tr
                    key={`${row.sku}-${row.marketplace}`}
                    className="transition hover:bg-stone-50/80 dark:hover:bg-slate-800/40"
                  >
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex h-6 w-6 items-center justify-center rounded-md text-xs font-bold ${abcBadgeClass(
                          row.abc_class
                        )}`}
                      >
                        {row.abc_class}
                      </span>
                    </td>
                    <td className="max-w-xs px-4 py-3">
                      <div className="truncate font-medium text-slate-900 dark:text-slate-100">
                        {row.title}
                      </div>
                      <div className="font-mono text-[11px] text-slate-400">{row.sku}</div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                          row.marketplace === "wb"
                            ? "bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300"
                            : "bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300"
                        }`}
                      >
                        {row.marketplace === "wb" ? "WB" : "Ozon"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-slate-900 dark:text-slate-100">
                      {formatRub(row.revenue_rub)}
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-semibold ${
                        row.net_profit_rub >= 0
                          ? "text-[#1f6b53] dark:text-emerald-400"
                          : "text-rose-600 dark:text-rose-400"
                      }`}
                    >
                      {formatRub(row.net_profit_rub)}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-700 dark:text-slate-300">
                      {formatPercent(row.margin_pct)}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-500 dark:text-slate-400">
                      {formatPercent(row.share_pct)}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-700 dark:text-slate-300">
                      {formatNumber(row.stock_qty)} шт.
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                          row.days_of_stock_left < 7
                            ? "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                            : lowStock
                              ? "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                              : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                        }`}
                      >
                        {formatDecimal(row.days_of_stock_left)} дн.
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-slate-900 dark:text-slate-100">
                      {row.restock_qty > 0 ? `+${formatNumber(row.restock_qty)} шт.` : "-"}
                    </td>
                  </tr>
                );
              })}
              {!loading && (data?.abc?.length ?? 0) === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-slate-500">
                    Нет данных по SKU за выбранный период
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
