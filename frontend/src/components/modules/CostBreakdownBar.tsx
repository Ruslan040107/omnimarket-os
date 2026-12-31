import type { UnitEconCalcResponse } from "../../lib/types";
import { formatPercent, formatRub } from "../../lib/format";

interface CostBreakdownBarProps {
  result: UnitEconCalcResponse;
}

interface Segment {
  key: string;
  label: string;
  value: number;
  barClass: string;
  dotClass: string;
}

export default function CostBreakdownBar({ result }: CostBreakdownBarProps) {
  const { breakdown, price_rub } = result;
  const positiveProfit = Math.max(0, breakdown.net_profit_rub);
  const segments: Segment[] = [
    {
      key: "cogs",
      label: "Себестоимость",
      value: Math.max(0, breakdown.cogs_rub),
      barClass: "bg-slate-700 dark:bg-slate-400",
      dotClass: "bg-slate-700 dark:bg-slate-400",
    },
    {
      key: "commission",
      label: "Комиссия МП",
      value: Math.max(0, breakdown.commission_rub),
      barClass: "bg-indigo-500",
      dotClass: "bg-indigo-500",
    },
    {
      key: "logistics",
      label: "Логистика и возвраты",
      value: Math.max(0, breakdown.logistics_rub),
      barClass: "bg-amber-500",
      dotClass: "bg-amber-500",
    },
    {
      key: "ad",
      label: "Реклама (ДРР)",
      value: Math.max(0, breakdown.ad_spend_rub),
      barClass: "bg-orange-500",
      dotClass: "bg-orange-500",
    },
    {
      key: "storage",
      label: "Хранение",
      value: Math.max(0, breakdown.storage_rub),
      barClass: "bg-sky-500",
      dotClass: "bg-sky-500",
    },
    {
      key: "tax",
      label: "Налог",
      value: Math.max(0, breakdown.tax_rub),
      barClass: "bg-violet-500",
      dotClass: "bg-violet-500",
    },
    {
      key: "profit",
      label: "Чистая прибыль",
      value: positiveProfit,
      barClass: "bg-[#1f6b53] dark:bg-emerald-500",
      dotClass: "bg-[#1f6b53] dark:bg-emerald-500",
    },
  ];

  const totalBar = Math.max(
    price_rub,
    segments.reduce((acc, s) => acc + s.value, 0),
    1
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold text-slate-800 dark:text-slate-100">
          Структура цены ({formatRub(price_rub)})
        </span>
        <span className="tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
          Расходы: {formatRub(result.total_costs_rub)}
        </span>
      </div>

      {/* Stacked visual bar */}
      <div className="flex h-3.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
        {segments.map((seg) => {
          const pct = (seg.value / totalBar) * 100;
          if (pct <= 0.4) return null;
          return (
            <div
              key={seg.key}
              style={{ width: `${pct}%` }}
              className={`${seg.barClass} transition-all duration-200`}
              title={`${seg.label}: ${formatRub(seg.value, true)} (${formatPercent(pct)})`}
            />
          );
        })}
      </div>

      {breakdown.net_profit_rub < 0 ? (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-300">
          Убыток на единицу: <strong className="tabular-nums">{formatRub(breakdown.net_profit_rub, true)}</strong>.
          Минимальная цена безубыточности:{" "}
          <strong className="tabular-nums">{formatRub(result.breakeven_price_rub)}</strong>.
        </div>
      ) : null}

      {/* Detailed breakdown rows */}
      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
        {segments.map((seg) => {
          const share = price_rub > 0 ? (seg.value / price_rub) * 100 : 0;
          const displayVal =
            seg.key === "profit" ? breakdown.net_profit_rub : seg.value;
          return (
            <div
              key={seg.key}
              className="flex items-center justify-between rounded-lg border border-slate-100 bg-stone-50/70 px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-950/50"
            >
              <div className="flex items-center gap-2 truncate">
                <span className={`h-2.5 w-2.5 shrink-0 rounded-xs ${seg.dotClass}`} />
                <span className="truncate text-slate-600 dark:text-slate-300">{seg.label}</span>
              </div>
              <div className="ml-2 flex shrink-0 items-center gap-2 tabular-nums">
                <span
                  className={`font-semibold ${
                    seg.key === "profit"
                      ? displayVal >= 0
                        ? "text-[#1f6b53] dark:text-emerald-400"
                        : "text-rose-600 dark:text-rose-400"
                      : "text-slate-900 dark:text-slate-100"
                  }`}
                >
                  {formatRub(displayVal, true)}
                </span>
                <span className="w-11 text-right text-[11px] text-slate-400">
                  {formatPercent(seg.key === "profit" ? result.margin_pct : share)}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
