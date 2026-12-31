import { useMemo, useState } from "react";
import type { DailySeriesPoint } from "../lib/types";
import { formatCompactRub, formatNumber, formatRub, formatShortDate } from "../lib/format";

interface PnlChartProps {
  series: DailySeriesPoint[];
}

export default function PnlChart({ series }: PnlChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 760;
  const height = 260;
  const padLeft = 64;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 30;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  const { minVal, maxVal, yTicks, revPath, revArea, profitPath, points } = useMemo(() => {
    if (!series.length) {
      return {
        minVal: 0,
        maxVal: 100,
        yTicks: [0, 50, 100],
        revPath: "",
        revArea: "",
        profitPath: "",
        points: [] as Array<{
          x: number;
          revY: number;
          profitY: number;
          item: DailySeriesPoint;
        }>,
      };
    }

    let min = 0;
    let max = 0;
    for (const p of series) {
      if (p.revenue_rub > max) max = p.revenue_rub;
      if (p.net_profit_rub > max) max = p.net_profit_rub;
      if (p.net_profit_rub < min) min = p.net_profit_rub;
    }
    if (max <= min) {
      max = min + 1000;
    }
    const padding = (max - min) * 0.1;
    const top = max + padding;
    const bottom = min < 0 ? min - padding : 0;
    const span = top - bottom || 1;

    const toX = (idx: number) =>
      series.length === 1
        ? padLeft + chartW / 2
        : padLeft + (idx / (series.length - 1)) * chartW;
    const toY = (val: number) => padTop + chartH - ((val - bottom) / span) * chartH;

    const pts = series.map((item, idx) => ({
      x: toX(idx),
      revY: toY(item.revenue_rub),
      profitY: toY(item.net_profit_rub),
      item,
    }));

    const lineRev = pts
      .map((p, idx) => `${idx === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.revY.toFixed(1)}`)
      .join(" ");
    const baseY = toY(Math.max(0, bottom));
    const areaRev =
      pts.length > 0
        ? `${lineRev} L ${pts[pts.length - 1].x.toFixed(1)} ${baseY.toFixed(1)} L ${pts[0].x.toFixed(1)} ${baseY.toFixed(1)} Z`
        : "";
    const lineProfit = pts
      .map((p, idx) => `${idx === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.profitY.toFixed(1)}`)
      .join(" ");

    const ticks = [0, 0.25, 0.5, 0.75, 1].map((r) => bottom + span * r);

    return {
      minVal: bottom,
      maxVal: top,
      yTicks: ticks,
      revPath: lineRev,
      revArea: areaRev,
      profitPath: lineProfit,
      points: pts,
    };
  }, [series, chartW, chartH]);

  if (!series.length) {
    return (
      <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-slate-200 text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400">
        Нет данных за выбранный период
      </div>
    );
  }

  const activePoint = hoverIdx !== null ? points[hoverIdx] : null;
  const span = maxVal - minVal || 1;
  const toY = (val: number) => padTop + chartH - ((val - minVal) / span) * chartH;

  const xLabelStep = Math.max(1, Math.ceil(series.length / 7));

  return (
    <div className="relative w-full select-none">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
            <span className="h-2.5 w-2.5 rounded-full bg-slate-500 dark:bg-slate-400" />
            Выручка
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
            <span className="h-2.5 w-2.5 rounded-full bg-[#1f6b53] dark:bg-emerald-400" />
            Чистая прибыль
          </span>
        </div>
        <span className="text-slate-500 dark:text-slate-400">
          Наведите на график для детализации по дням
        </span>
      </div>

      <div className="relative w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-64 w-full"
          role="img"
          aria-label="График выручки и чистой прибыли"
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id="omRevFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity="0.14" />
              <stop offset="100%" stopColor="currentColor" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Horizontal gridlines */}
          {yTicks.map((tick, idx) => {
            const y = toY(tick);
            return (
              <g key={idx}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  className="stroke-slate-200 dark:stroke-slate-800"
                  strokeWidth="1"
                  strokeDasharray={tick === 0 ? undefined : "3 3"}
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="tabular-nums fill-slate-400 text-[10px] dark:fill-slate-500"
                >
                  {formatCompactRub(tick)}
                </text>
              </g>
            );
          })}

          {/* Revenue area & line */}
          <path d={revArea} fill="url(#omRevFill)" className="text-slate-500 dark:text-slate-400" />
          <path
            d={revPath}
            fill="none"
            className="stroke-slate-500 dark:stroke-slate-400"
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
          />

          {/* Net profit line */}
          <path
            d={profitPath}
            fill="none"
            className="stroke-[#1f6b53] dark:stroke-emerald-400"
            strokeWidth="2.5"
            strokeLinejoin="round"
            strokeLinecap="round"
          />

          {/* X axis labels */}
          {points.map((pt, idx) => {
            if (idx % xLabelStep !== 0 && idx !== points.length - 1) return null;
            return (
              <text
                key={pt.item.date}
                x={pt.x}
                y={height - 8}
                textAnchor="middle"
                className="tabular-nums fill-slate-400 text-[10px] dark:fill-slate-500"
              >
                {formatShortDate(pt.item.date)}
              </text>
            );
          })}

          {/* Hover vertical line & markers */}
          {activePoint ? (
            <g>
              <line
                x1={activePoint.x}
                y1={padTop}
                x2={activePoint.x}
                y2={padTop + chartH}
                className="stroke-slate-300 dark:stroke-slate-600"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
              <circle
                cx={activePoint.x}
                cy={activePoint.revY}
                r="4"
                className="fill-white stroke-slate-600 dark:fill-slate-900 dark:stroke-slate-300"
                strokeWidth="2"
              />
              <circle
                cx={activePoint.x}
                cy={activePoint.profitY}
                r="4.5"
                className="fill-white stroke-[#1f6b53] dark:fill-slate-900 dark:stroke-emerald-400"
                strokeWidth="2.2"
              />
            </g>
          ) : null}

          {/* Invisible hit zones for smooth hover */}
          {points.map((pt, idx) => {
            const sliceW = chartW / Math.max(points.length, 1);
            return (
              <rect
                key={pt.item.date}
                x={Math.max(padLeft, pt.x - sliceW / 2)}
                y={padTop}
                width={Math.max(sliceW, 8)}
                height={chartH}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(idx)}
              />
            );
          })}
        </svg>

        {activePoint ? (
          <div
            className="pointer-events-none absolute top-2 z-10 w-52 rounded-lg border border-slate-200 bg-white/95 p-3 text-xs shadow-lg backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/95"
            style={{
              left:
                activePoint.x > width * 0.62
                  ? `calc(${(activePoint.x / width) * 100}% - 13.5rem)`
                  : `calc(${(activePoint.x / width) * 100}% + 0.75rem)`,
            }}
          >
            <div className="mb-1.5 border-b border-slate-100 pb-1 font-semibold text-slate-900 dark:border-slate-800 dark:text-slate-100">
              {formatShortDate(activePoint.item.date)}
            </div>
            <div className="space-y-1 tabular-nums">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Выручка</span>
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  {formatRub(activePoint.item.revenue_rub)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Чистая прибыль</span>
                <span
                  className={`font-semibold ${
                    activePoint.item.net_profit_rub >= 0
                      ? "text-[#1f6b53] dark:text-emerald-400"
                      : "text-rose-600 dark:text-rose-400"
                  }`}
                >
                  {formatRub(activePoint.item.net_profit_rub)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Реклама</span>
                <span className="text-slate-700 dark:text-slate-300">
                  {formatRub(activePoint.item.ad_spend_rub)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Заказы</span>
                <span className="text-slate-700 dark:text-slate-300">
                  {formatNumber(activePoint.item.orders_qty)} шт.
                </span>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
