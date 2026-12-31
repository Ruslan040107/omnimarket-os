import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Plus,
  Radar,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { api, ApiError } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import type {
  AlertItem,
  CompetitorWatch,
  Marketplace,
} from "../lib/types";
import {
  formatDateTime,
  formatPercent,
  formatRub,
} from "../lib/format";
import PriceSparkline from "../components/modules/PriceSparkline";

const DEMO_PRESETS: {
  label: string;
  url: string;
  title: string;
  marketplace: Marketplace;
  targetPrice: number;
}[] = [
  {
    label: "demo://wb-hoodie",
    url: "demo://wb-hoodie",
    title: "Конкурент: Худи оверсайз WB",
    marketplace: "wb",
    targetPrice: 3290,
  },
  {
    label: "demo://ozon-tws",
    url: "demo://ozon-tws",
    title: "Конкурент: Наушники TWS ANC Ozon",
    marketplace: "ozon",
    targetPrice: 2690,
  },
  {
    label: "demo://wb-kettle",
    url: "demo://wb-kettle",
    title: "Конкурент: Заварник 1л WB",
    marketplace: "wb",
    targetPrice: 1190,
  },
];

export default function CompetitorRadarPage() {
  const { pushToast, refreshAlerts } = useAuth();
  const [watches, setWatches] = useState<CompetitorWatch[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [checkingId, setCheckingId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [recentAlertsByWatch, setRecentAlertsByWatch] = useState<Record<number, AlertItem[]>>({});
  const [lastTriggeredBanner, setLastTriggeredBanner] = useState<AlertItem[]>([]);

  // Add-watch form state
  const [title, setTitle] = useState<string>("");
  const [marketplace, setMarketplace] = useState<Marketplace>("wb");
  const [url, setUrl] = useState<string>("demo://wb-hoodie");
  const [targetPrice, setTargetPrice] = useState<string>("3290");
  const [dropThreshold, setDropThreshold] = useState<string>("5");
  const [creating, setCreating] = useState<boolean>(false);

  const loadWatches = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.getCompetitors();
      setWatches(list);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Не удалось загрузить радар конкурентов");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWatches();
  }, [loadWatches]);

  const stats = useMemo(() => {
    const belowTarget = watches.filter(
      (w) =>
        w.last_price_rub !== null &&
        w.target_price_rub !== null &&
        w.last_price_rub <= w.target_price_rub
    ).length;
    const outOfStock = watches.filter((w) => !w.in_stock).length;
    return { total: watches.length, belowTarget, outOfStock };
  }, [watches]);

  const handleApplyPreset = (preset: (typeof DEMO_PRESETS)[number]) => {
    setTitle(preset.title);
    setMarketplace(preset.marketplace);
    setUrl(preset.url);
    setTargetPrice(String(preset.targetPrice));
  };

  const handleCreateWatch = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    const cleanUrl = url.trim();
    const parsedTarget = Number(targetPrice.replace(",", "."));
    const parsedDrop = Number(dropThreshold.replace(",", "."));

    if (!cleanTitle || !cleanUrl || !Number.isFinite(parsedTarget) || parsedTarget <= 0) {
      pushToast({
        severity: "warning",
        title: "Заполните форму",
        message: "Укажите название, URL и корректную целевую цену в рублях",
      });
      return;
    }

    setCreating(true);
    try {
      const created = await api.createCompetitor({
        title: cleanTitle,
        marketplace,
        url: cleanUrl,
        target_price_rub: parsedTarget,
        drop_threshold_pct: Number.isFinite(parsedDrop) && parsedDrop >= 0.5 ? parsedDrop : 5,
      });
      setWatches((prev) => [...prev, created]);
      setTitle("");
      pushToast({
        severity: "success",
        title: "Конкурент добавлен",
        message: `${created.title} - нажмите «Проверить сейчас» для первого снимка цены`,
      });
    } catch (err) {
      pushToast({
        severity: "critical",
        title: "Ошибка добавления",
        message: err instanceof ApiError ? err.message : "Не удалось создать отслеживание",
      });
    } finally {
      setCreating(false);
    }
  };

  const handleCheckNow = async (watch: CompetitorWatch) => {
    setCheckingId(watch.id);
    try {
      const res = await api.checkCompetitor(watch.id);
      const history = await api.getCompetitorHistory(watch.id).catch(() => null);
      const triggered = res.triggered_alerts ?? res.alerts ?? [];

      setWatches((prev) =>
        prev.map((item) => {
          if (item.id !== watch.id) return item;
          const nextSnaps =
            history ??
            [...(item.snapshots ?? []), res.snapshot].filter(Boolean);
          return {
            ...item,
            ...(res.watch ?? {}),
            last_price_rub: res.price_rub,
            in_stock: res.in_stock,
            last_checked_at: res.checked_at ?? res.snapshot?.checked_at ?? item.last_checked_at,
            snapshots: nextSnaps.slice(-14),
          };
        })
      );

      if (triggered.length > 0) {
        setRecentAlertsByWatch((prev) => ({ ...prev, [watch.id]: triggered }));
        setLastTriggeredBanner(triggered);
        void refreshAlerts();
        pushToast({
          severity: triggered[0].severity,
          title: `Сработал алерт (${triggered.length})`,
          message: triggered[0].title,
        });
      } else {
        setRecentAlertsByWatch((prev) => ({ ...prev, [watch.id]: [] }));
        pushToast({
          severity: "info",
          title: "Цена проверена",
          message: `${watch.title}: ${formatRub(res.price_rub)} (${res.in_stock ? "в наличии" : "нет в наличии"})`,
        });
      }
    } catch (err) {
      pushToast({
        severity: "critical",
        title: "Ошибка проверки цены",
        message: err instanceof ApiError ? err.message : "Не удалось выполнить проверку",
      });
    } finally {
      setCheckingId(null);
    }
  };

  const handleDelete = async (watch: CompetitorWatch) => {
    setDeletingId(watch.id);
    try {
      await api.deleteCompetitor(watch.id);
      setWatches((prev) => prev.filter((item) => item.id !== watch.id));
      pushToast({
        severity: "info",
        title: "Отслеживание удалено",
        message: watch.title,
      });
    } catch (err) {
      pushToast({
        severity: "critical",
        title: "Не удалось удалить",
        message: err instanceof ApiError ? err.message : "Ошибка удаления",
      });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top KPI summary bar */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200/90 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Отслеживаемые карточки
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {stats.total}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200/90 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Ниже целевой цены (демпинг)
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-rose-600 dark:text-rose-400">
            {stats.belowTarget}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200/90 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Конкурент Out of stock
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-[#1f6b53] dark:text-emerald-400">
            {stats.outOfStock}
          </div>
        </div>
      </div>

      {/* Newly triggered alerts banner */}
      {lastTriggeredBanner.length > 0 ? (
        <div className="rounded-xl border border-amber-300 bg-amber-50/90 p-4 dark:border-amber-800 dark:bg-amber-950/40">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-900 dark:text-amber-200">
              <BellRing className="h-4 w-4 text-amber-600 dark:text-amber-400" />
              <span>Сработали новые ценовые алерты ({lastTriggeredBanner.length})</span>
            </div>
            <button
              type="button"
              onClick={() => setLastTriggeredBanner([])}
              className="text-xs font-medium text-amber-700 hover:underline dark:text-amber-300"
            >
              Скрыть
            </button>
          </div>
          <div className="mt-2 space-y-1.5">
            {lastTriggeredBanner.map((al) => (
              <div
                key={al.id}
                className="rounded-lg bg-white/80 px-3 py-2 text-xs dark:bg-slate-900/80"
              >
                <span className="font-semibold text-slate-900 dark:text-white">{al.title}:</span>{" "}
                <span className="text-slate-600 dark:text-slate-300">{al.message}</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* Add-watch form */}
      <div className="rounded-xl border border-slate-200/90 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Radar className="h-4 w-4 text-[#1f6b53] dark:text-emerald-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Добавить карточку конкурента в мониторинг
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-slate-400">Быстрые пресеты:</span>
            {DEMO_PRESETS.map((preset) => (
              <button
                key={preset.url}
                type="button"
                onClick={() => handleApplyPreset(preset)}
                className="rounded-md border border-slate-200 bg-stone-50 px-2 py-0.5 font-mono text-[11px] text-slate-700 transition hover:border-[#1f6b53] hover:text-[#1f6b53] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-emerald-500 dark:hover:text-emerald-400"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleCreateWatch} className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="md:col-span-3">
            <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
              Название карточки
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Напр. Худи BasicWear WB"
              className="w-full rounded-lg border border-slate-200 bg-stone-50/70 px-3 py-1.5 text-xs text-slate-900 focus:border-[#1f6b53] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div className="md:col-span-2">
            <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
              Площадка
            </label>
            <select
              value={marketplace}
              onChange={(e) => setMarketplace(e.target.value as Marketplace)}
              className="w-full rounded-lg border border-slate-200 bg-stone-50/70 px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#1f6b53] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            >
              <option value="wb">Wildberries (WB)</option>
              <option value="ozon">Ozon</option>
            </select>
          </div>

          <div className="md:col-span-3">
            <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
              URL товара или demo://
            </label>
            <input
              type="text"
              required
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="demo://wb-hoodie"
              className="w-full rounded-lg border border-slate-200 bg-stone-50/70 px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-[#1f6b53] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div className="md:col-span-2">
            <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
              Целевая цена (₽)
            </label>
            <input
              type="number"
              required
              min={1}
              step="10"
              value={targetPrice}
              onChange={(e) => setTargetPrice(e.target.value)}
              className="tabular-nums w-full rounded-lg border border-slate-200 bg-stone-50/70 px-3 py-1.5 text-xs text-slate-900 focus:border-[#1f6b53] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div className="md:col-span-1">
            <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
              Падение %
            </label>
            <input
              type="number"
              min={0.5}
              max={90}
              step="0.5"
              value={dropThreshold}
              onChange={(e) => setDropThreshold(e.target.value)}
              className="tabular-nums w-full rounded-lg border border-slate-200 bg-stone-50/70 px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#1f6b53] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div className="flex items-end md:col-span-1">
            <button
              type="submit"
              disabled={creating}
              className="inline-flex w-full items-center justify-center gap-1 rounded-lg bg-[#1f6b53] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#17523f] disabled:opacity-60 dark:bg-emerald-600 dark:hover:bg-emerald-500"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{creating ? "..." : "Добавить"}</span>
            </button>
          </div>
        </form>
      </div>

      {error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      ) : null}

      {/* Tracked competitors grid */}
      {loading && watches.length === 0 ? (
        <div className="flex h-48 items-center justify-center rounded-xl border border-slate-200 bg-white text-sm text-slate-400 dark:border-slate-800 dark:bg-slate-900">
          Загрузка отслеживаемых конкурентов...
        </div>
      ) : watches.length === 0 ? (
        <div className="flex h-48 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-white text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
          <Radar className="h-7 w-7 text-slate-400" />
          <p>Пока нет отслеживаемых конкурентов - добавьте первый выше</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {watches.map((watch) => {
            const isChecking = checkingId === watch.id;
            const isDeleting = deletingId === watch.id;
            const currentPrice = watch.last_price_rub;
            const target = watch.target_price_rub;
            const isBelowTarget =
              currentPrice !== null && target !== null && currentPrice <= target;
            const diffToTargetPct =
              currentPrice !== null && target !== null && target > 0
                ? ((currentPrice - target) / target) * 100
                : null;
            const watchAlerts = recentAlertsByWatch[watch.id] ?? [];

            return (
              <div
                key={watch.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-5 transition hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
              >
                <div>
                  {/* Card header */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            watch.marketplace === "wb"
                              ? "bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300"
                              : "bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300"
                          }`}
                        >
                          {watch.marketplace === "wb" ? "WB" : "Ozon"}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            watch.in_stock
                              ? "bg-emerald-50 text-[#1f6b53] dark:bg-emerald-950/60 dark:text-emerald-400"
                              : "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                          }`}
                        >
                          {watch.in_stock ? (
                            <CheckCircle2 className="h-3 w-3" />
                          ) : (
                            <AlertTriangle className="h-3 w-3" />
                          )}
                          {watch.in_stock ? "В наличии" : "Out of stock"}
                        </span>
                        <span className="tabular-nums text-[11px] text-slate-400">
                          Порог: -{formatPercent(watch.drop_threshold_pct, 0)}
                        </span>
                      </div>
                      <h3 className="mt-2 truncate text-sm font-semibold text-slate-900 dark:text-white">
                        {watch.title}
                      </h3>
                      <p className="truncate font-mono text-[11px] text-slate-400">{watch.url}</p>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleDelete(watch)}
                      disabled={isDeleting}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-400 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50 dark:border-slate-700 dark:hover:border-rose-900 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                      title="Удалить отслеживание"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {/* Price & Target row */}
                  <div className="my-4 grid grid-cols-2 gap-3 tabular-nums">
                    <div className="rounded-lg border border-slate-100 bg-stone-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Текущая цена
                      </div>
                      <div className="mt-0.5 text-lg font-bold text-slate-900 dark:text-white">
                        {currentPrice !== null ? formatRub(currentPrice) : "Не проверено"}
                      </div>
                    </div>

                    <div
                      className={`rounded-lg border p-3 ${
                        isBelowTarget
                          ? "border-rose-200 bg-rose-50/70 dark:border-rose-900/70 dark:bg-rose-950/40"
                          : "border-slate-100 bg-stone-50/70 dark:border-slate-800 dark:bg-slate-950/60"
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                        <span>Целевой порог</span>
                        {isBelowTarget ? (
                          <span className="font-semibold text-rose-600 dark:text-rose-400">
                            Достигнут!
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-0.5 flex items-baseline gap-2">
                        <span className="text-lg font-bold text-slate-900 dark:text-white">
                          {target !== null ? formatRub(target) : "-"}
                        </span>
                        {diffToTargetPct !== null ? (
                          <span
                            className={`text-[11px] font-semibold ${
                              diffToTargetPct <= 0
                                ? "text-rose-600 dark:text-rose-400"
                                : "text-slate-500 dark:text-slate-400"
                            }`}
                          >
                            ({diffToTargetPct > 0 ? "+" : ""}
                            {formatPercent(diffToTargetPct)})
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  {/* Price History Sparkline */}
                  <PriceSparkline
                    snapshots={watch.snapshots ?? []}
                    targetPrice={watch.target_price_rub}
                  />

                  {/* Inline triggered alerts for this watch */}
                  {watchAlerts.length > 0 ? (
                    <div className="mt-3 space-y-1.5">
                      {watchAlerts.map((al) => (
                        <div
                          key={al.id}
                          className="rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-200"
                        >
                          <div className="font-semibold">{al.title}</div>
                          <div className="mt-0.5 text-[11px] opacity-90">{al.message}</div>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>

                {/* Footer */}
                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
                  <span className="tabular-nums text-[11px] text-slate-400">
                    Проверка: {formatDateTime(watch.last_checked_at)}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCheckNow(watch)}
                    disabled={isChecking}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#1f6b53] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#17523f] disabled:opacity-60 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${isChecking ? "animate-spin" : ""}`} />
                    <span>{isChecking ? "Проверяем..." : "Проверить сейчас"}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
