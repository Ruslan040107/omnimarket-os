import { useMemo, useState } from "react";
import type { CompetitorSnapshot } from "../../lib/types";
import { formatDateTime, formatRub } from "../../lib/format";

interface PriceSparklineProps {
  snapshots: CompetitorSnapshot[];
  targetPrice?: number | null;
}

export default function PriceSparkline({ snapshots, targetPrice }: PriceSparklineProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const chart = useMemo(() => {
    const width = 420;
    const height = 112;
    const padX = 12;
    const padY = 14;

    if (!snapshots || snapshots.length === 0) {
      return null;
    }

    const prices = snapshots.map((s) => s.price_rub);
    if (targetPrice && targetPrice > 0) {
      prices.push(targetPrice);
    }

    const rawMin = Math.min(...prices);
    const rawMax = Math.max(...prices);
    const span = Math.max(rawMax - rawMin, rawMax * 0.06, 50);
    const minVal = Math.max(0, rawMin - span * 0.15);
    const maxVal = rawMax + span * 0.15;
    const range = Math.max(1, maxVal - minVal);

    const innerW = width - padX * 2;
    const innerH = height - padY * 2;

    const toY = (val: number) => padY + innerH - ((val - minVal) / range) * innerH;
    const toX = (idx: number) =>
      snapshots.length === 1
        ? width / 2
        : padX + (idx / (snapshots.length - 1)) * innerW;

    const points = snapshots.map((snap, idx) => ({
      x: toX(idx),
      y: toY(snap.price_rub),
      snap,
    }));

    const linePath = points
      .map((p, idx) => `${idx === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(" ");

    const areaPath =
      points.length > 1
        ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(height - padY).toFixed(1)} L ${points[0].x.toFixed(1)} ${(height - padY).toFixed(1)} Z`
        : "";

    const targetY = targetPrice && targetPrice > 0 ? toY(targetPrice) : null;
    const firstPrice = snapshots[0].price_rub;
    const lastPrice = snapshots[snapshots.length - 1].price_rub;
    const isBelowTarget = targetPrice != null && lastPrice <= targetPrice;

    return {
      width,
      height,
      padX,
      padY,
      points,
      linePath,
      areaPath,
      targetY,
      minPrice: Math.min(...snapshots.map((s) => s.price_rub)),
      maxPrice: Math.max(...snapshots.map((s) => s.price_rub)),
      deltaPct: firstPrice > 0 ? ((lastPrice - firstPrice) / firstPrice) * 100 : 0,
      isBelowTarget,
    };
  }, [snapshots, targetPrice]);

  if (!chart) {
    return (
      <div className="flex h-28 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-stone-50/60 text-xs text-slate-400 dark:border-slate-800 dark:bg-slate-950/40">
        История цен появится после первой проверки
      </div>
    );
  }

  const activePoint = hoverIdx !== null ? chart.points[hoverIdx] : null;
  const strokeColor = chart.isBelowTarget ? "#e11d48" : "#1f6b53";
  const areaFill = chart.isBelowTarget ? "rgba(225, 29, 72, 0.10)" : "rgba(16, 185, 129, 0.11)";

  return (
    <div className="relative rounded-lg border border-slate-200/80 bg-stone-50/60 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
      <div className="mb-1 flex items-center justify-between text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
        <span>
          Мин: <strong className="text-slate-700 dark:text-slate-200">{formatRub(chart.minPrice)}</strong>
        </span>
        <span>
          Макс: <strong className="text-slate-700 dark:text-slate-200">{formatRub(chart.maxPrice)}</strong>
        </span>
        <span
          className={
            chart.deltaPct < 0
              ? "font-semibold text-rose-600 dark:text-rose-400"
              : chart.deltaPct > 0
                ? "font-semibold text-[#1f6b53] dark:text-emerald-400"
                : "text-slate-500"
          }
        >
          {chart.deltaPct > 0 ? "+" : ""}
          {chart.deltaPct.toFixed(1).replace(".", ",")}%
        </span>
      </div>

      <svg
        viewBox={`0 0 ${chart.width} ${chart.height}`}
        className="h-24 w-full overflow-visible"
        onMouseLeave={() => setHoverIdx(null)}
      >
        {/* Target price dashed threshold */}
        {chart.targetY !== null ? (
          <g>
            <line
              x1={chart.padX}
              x2={chart.width - chart.padX}
              y1={chart.targetY}
              y2={chart.targetY}
              stroke="#d97706"
              strokeWidth="1.2"
              strokeDasharray="4 4"
            />
            <text
              x={chart.width - chart.padX}
              y={Math.max(10, chart.targetY - 4)}
              textAnchor="end"
              className="fill-amber-600 text-[9px] font-semibold dark:fill-amber-400"
            >
              Цель {formatRub(targetPrice)}
            </text>
          </g>
        ) : null}

        {/* Area */}
        {chart.areaPath ? <path d={chart.areaPath} fill={areaFill} /> : null}

        {/* Line */}
        {chart.points.length > 1 ? (
          <path
            d={chart.linePath}
            fill="none"
            stroke={strokeColor}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}

        {/* Interactive points */}
        {chart.points.map((pt, idx) => {
          const isLast = idx === chart.points.length - 1;
          const isHovered = hoverIdx === idx;
          return (
            <g
              key={pt.snap.id ?? idx}
              onMouseEnter={() => setHoverIdx(idx)}
              className="cursor-pointer"
            >
              <circle cx={pt.x} cy={pt.y} r={10} fill="transparent" />
              <circle
                cx={pt.x}
                cy={pt.y}
                r={isHovered ? 4.5 : isLast ? 3.5 : 2.3}
                fill={!pt.snap.in_stock ? "#94a3b8" : strokeColor}
                stroke="white"
                strokeWidth={isHovered || isLast ? 1.5 : 0.8}
              />
            </g>
          );
        })}
      </svg>

      {activePoint ? (
        <div className="mt-1 flex items-center justify-between rounded-md bg-white px-2 py-1 text-[11px] tabular-nums shadow-2xs ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700">
          <span className="text-slate-500 dark:text-slate-400">
            {formatDateTime(activePoint.snap.checked_at)}
          </span>
          <span className="font-semibold text-slate-900 dark:text-white">
            {formatRub(activePoint.snap.price_rub)}
          </span>
          <span
            className={
              activePoint.snap.in_stock
                ? "font-medium text-[#1f6b53] dark:text-emerald-400"
                : "font-medium text-rose-600 dark:text-rose-400"
            }
          >
            {activePoint.snap.in_stock ? "В наличии" : "Out of stock"}
          </span>
        </div>
      ) : (
        <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400">
          <span>{formatDateTime(snapshots[0]?.checked_at)}</span>
          <span>Наведите на точку для деталей</span>
          <span>{formatDateTime(snapshots[snapshots.length - 1]?.checked_at)}</span>
        </div>
      )}
    </div>
  );
}
