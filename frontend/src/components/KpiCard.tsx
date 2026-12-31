import type { LucideIcon } from "lucide-react";

export type KpiTone = "default" | "positive" | "warning" | "danger";

interface KpiCardProps {
  label: string;
  value: string;
  sublabel?: string;
  badge?: string;
  tone?: KpiTone;
  icon: LucideIcon;
}

export default function KpiCard({
  label,
  value,
  sublabel,
  badge,
  tone = "default",
  icon: Icon,
}: KpiCardProps) {
  const toneClasses: Record<KpiTone, { icon: string; badge: string; value: string }> = {
    default: {
      icon: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
      badge: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
      value: "text-slate-900 dark:text-slate-50",
    },
    positive: {
      icon: "bg-emerald-50 text-[#1f6b53] dark:bg-emerald-950/60 dark:text-emerald-400",
      badge: "bg-emerald-50 text-[#1f6b53] dark:bg-emerald-950/60 dark:text-emerald-400",
      value: "text-slate-900 dark:text-slate-50",
    },
    warning: {
      icon: "bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400",
      badge: "bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400",
      value: "text-amber-700 dark:text-amber-400",
    },
    danger: {
      icon: "bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-400",
      badge: "bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-400",
      value: "text-rose-700 dark:text-rose-400",
    },
  };

  const styles = toneClasses[tone];

  return (
    <div className="flex flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-4 transition hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700">
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-medium tracking-wide text-slate-500 uppercase dark:text-slate-400">
          {label}
        </span>
        <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${styles.icon}`}>
          <Icon className="h-4 w-4" />
        </div>
      </div>

      <div className="mt-3">
        <div className={`tabular-nums text-2xl font-semibold tracking-tight ${styles.value}`}>
          {value}
        </div>
        <div className="mt-1.5 flex items-center justify-between gap-2">
          {sublabel ? (
            <span className="truncate text-xs text-slate-500 dark:text-slate-400">
              {sublabel}
            </span>
          ) : (
            <span />
          )}
          {badge ? (
            <span
              className={`tabular-nums shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-medium ${styles.badge}`}
            >
              {badge}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
