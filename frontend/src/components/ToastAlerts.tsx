import { AlertTriangle, CheckCircle2, Info, X, ShieldAlert } from "lucide-react";
import { useAuth } from "../context/AuthContext";

export default function ToastAlerts() {
  const { toasts, dismissToast } = useAuth();

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-full max-w-sm flex-col gap-2.5"
    >
      {toasts.map((toast) => {
        const styleMap = {
          critical: {
            border: "border-rose-300 dark:border-rose-800/80",
            iconBg: "bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400",
            Icon: ShieldAlert,
          },
          warning: {
            border: "border-amber-300 dark:border-amber-800/80",
            iconBg: "bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400",
            Icon: AlertTriangle,
          },
          success: {
            border: "border-emerald-300 dark:border-emerald-800/80",
            iconBg: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400",
            Icon: CheckCircle2,
          },
          info: {
            border: "border-slate-200 dark:border-slate-700",
            iconBg: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
            Icon: Info,
          },
        }[toast.severity];

        const Icon = styleMap.Icon;

        return (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-start gap-3 rounded-xl border bg-white p-3.5 shadow-lg shadow-slate-900/10 dark:bg-slate-900 dark:shadow-black/40 ${styleMap.border}`}
          >
            <div className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${styleMap.iconBg}`}>
              <Icon className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {toast.title}
              </p>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                {toast.message}
              </p>
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              className="rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              aria-label="Закрыть уведомление"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
