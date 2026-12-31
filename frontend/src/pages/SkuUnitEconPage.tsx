import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Calculator,
  Package,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
} from "lucide-react";
import { api, ApiError } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import type {
  AbcClass,
  Marketplace,
  ProductItem,
  TaxSystem,
  UnitEconCalcRequest,
  UnitEconCalcResponse,
} from "../lib/types";
import {
  formatDecimal,
  formatNumber,
  formatPercent,
  formatRub,
} from "../lib/format";
import CostBreakdownBar from "../components/modules/CostBreakdownBar";

const TAX_OPTIONS: { value: TaxSystem; label: string }[] = [
  { value: "usn6", label: "УСН 6%" },
  { value: "npd4", label: "НПД 4%" },
  { value: "usn15", label: "УСН 15%" },
];

const DEFAULT_CALC: UnitEconCalcRequest = {
  price_rub: 2490,
  cost_rub: 780,
  commission_pct: 17,
  logistics_rub: 105,
  storage_rub_day: 1.5,
  storage_days: 30,
  buyout_pct: 82,
  ad_drr_pct: 8,
  tax_system: "usn6",
  return_logistics_rub: 50,
};

export default function SkuUnitEconPage() {
  const { workspace, pushToast } = useAuth();
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState<string>("");
  const [marketplaceFilter, setMarketplaceFilter] = useState<Marketplace | "">("");
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const [form, setForm] = useState<UnitEconCalcRequest>(() => ({
    ...DEFAULT_CALC,
    tax_system: workspace?.tax_system ?? "usn6",
  }));
  const [calcResult, setCalcResult] = useState<UnitEconCalcResponse | null>(null);
  const [calcLoading, setCalcLoading] = useState<boolean>(false);
  const [calcError, setCalcError] = useState<string | null>(null);
  const [savingSku, setSavingSku] = useState<boolean>(false);
  const debounceRef = useRef<number | null>(null);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.getProducts();
      setProducts(list);
      setSelectedId((prev) => {
        if (prev !== null && list.some((p) => p.id === prev)) return prev;
        return list.length > 0 ? list[0].id : null;
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Не удалось загрузить каталог SKU");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProducts();
  }, [loadProducts]);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedId) ?? null,
    [products, selectedId]
  );

  const preloadFromProduct = useCallback(
    (product: ProductItem) => {
      setSelectedId(product.id);
      setForm({
        price_rub: product.price_rub,
        cost_rub: product.cost_rub,
        commission_pct: product.commission_pct,
        logistics_rub: product.logistics_rub,
        storage_rub_day: product.storage_rub_day,
        storage_days: 30,
        buyout_pct: product.buyout_pct,
        ad_drr_pct: product.drr_pct != null ? Number(product.drr_pct.toFixed(1)) : 8,
        tax_system: workspace?.tax_system ?? "usn6",
        return_logistics_rub: 50,
      });
    },
    [workspace?.tax_system]
  );

  // Preload first SKU once products arrive
  const initialPreloaded = useRef(false);
  useEffect(() => {
    if (!initialPreloaded.current && selectedProduct) {
      initialPreloaded.current = true;
      preloadFromProduct(selectedProduct);
    }
  }, [selectedProduct, preloadFromProduct]);

  const runCalc = useCallback(async (payload: UnitEconCalcRequest) => {
    setCalcLoading(true);
    setCalcError(null);
    try {
      const res = await api.calcUnitEconomics(payload);
      setCalcResult(res);
    } catch (err) {
      setCalcError(err instanceof ApiError ? err.message : "Ошибка расчета юнит-экономики");
    } finally {
      setCalcLoading(false);
    }
  }, []);

  // Live debounced recalculation on any input change
  useEffect(() => {
    if (debounceRef.current) {
      window.clearTimeout(debounceRef.current);
    }
    debounceRef.current = window.setTimeout(() => {
      void runCalc(form);
    }, 180);
    return () => {
      if (debounceRef.current) {
        window.clearTimeout(debounceRef.current);
      }
    };
  }, [form, runCalc]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (marketplaceFilter && p.marketplace !== marketplaceFilter) return false;
      if (!q) return true;
      return (
        p.sku.toLowerCase().includes(q) ||
        p.title.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [products, search, marketplaceFilter]);

  const stats = useMemo(() => {
    const lowStock = products.filter(
      (p) => p.days_of_stock_left !== null && p.days_of_stock_left !== undefined && p.days_of_stock_left < 10
    ).length;
    const totalRestock = products.reduce((sum, p) => sum + (p.restock_qty ?? 0), 0);
    return { total: products.length, lowStock, totalRestock };
  }, [products]);

  const updateField = <K extends keyof UnitEconCalcRequest>(
    key: K,
    value: UnitEconCalcRequest[K]
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const parseNum = (raw: string, fallback = 0): number => {
    const normalized = raw.replace(",", ".");
    const n = Number(normalized);
    return Number.isFinite(n) ? n : fallback;
  };

  const handleSaveToSku = async () => {
    if (!selectedProduct) return;
    setSavingSku(true);
    try {
      const updated = await api.updateProduct(selectedProduct.id, {
        price_rub: form.price_rub,
        cost_rub: form.cost_rub,
        commission_pct: form.commission_pct,
        logistics_rub: form.logistics_rub,
        buyout_pct: form.buyout_pct,
      });
      setProducts((prev) =>
        prev.map((item) => (item.id === updated.id ? { ...item, ...updated } : item))
      );
      pushToast({
        severity: "success",
        title: "Параметры SKU обновлены",
        message: `${updated.sku}: цена ${formatRub(updated.price_rub)}, себестоимость ${formatRub(updated.cost_rub)}`,
      });
    } catch (err) {
      pushToast({
        severity: "critical",
        title: "Не удалось сохранить SKU",
        message: err instanceof ApiError ? err.message : "Ошибка сохранения",
      });
    } finally {
      setSavingSku(false);
    }
  };

  const abcBadgeClass = (cls?: AbcClass | null) => {
    if (cls === "A") {
      return "bg-emerald-50 text-[#1f6b53] ring-1 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-400 dark:ring-emerald-900";
    }
    if (cls === "B") {
      return "bg-amber-50 text-amber-700 ring-1 ring-amber-200 dark:bg-amber-950/60 dark:text-amber-400 dark:ring-amber-900";
    }
    return "bg-slate-100 text-slate-600 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-700";
  };

  return (
    <div className="space-y-5">
      {/* Top summary & filters */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200/90 bg-white p-4 lg:flex-row lg:items-center lg:justify-between dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск по SKU, названию или категории..."
              className="w-full rounded-lg border border-slate-200 bg-stone-50/70 py-1.5 pr-3 pl-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1f6b53] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-emerald-500"
            />
          </div>

          <div className="inline-flex rounded-lg bg-stone-100 p-0.5 dark:bg-slate-800">
            {(
              [
                { value: "", label: "Все" },
                { value: "wb", label: "WB" },
                { value: "ozon", label: "Ozon" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.label}
                type="button"
                onClick={() => setMarketplaceFilter(opt.value)}
                className={`rounded-md px-3 py-1 text-xs font-semibold transition ${
                  marketplaceFilter === opt.value
                    ? "bg-[#1f6b53] text-white dark:bg-emerald-600"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
          <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-stone-50 px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-950">
            <Package className="h-3.5 w-3.5 text-slate-500" />
            <span className="text-slate-500 dark:text-slate-400">SKU:</span>
            <strong className="text-slate-900 dark:text-white">{stats.total}</strong>
          </div>
          <div
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 ${
              stats.lowStock > 0
                ? "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-300"
                : "border-emerald-200 bg-emerald-50 text-[#1f6b53] dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-300"
            }`}
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            <span>Остаток &lt; 10 дн.:</span>
            <strong>{stats.lowStock}</strong>
          </div>
          <div className="rounded-lg border border-slate-200 bg-stone-50 px-2.5 py-1.5 text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
            Дозаказ: <strong className="text-slate-900 dark:text-white">{formatNumber(stats.totalRestock)} шт.</strong>
          </div>
          <button
            type="button"
            onClick={() => void loadProducts()}
            disabled={loading}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            title="Обновить каталог"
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

      {/* Main grid: SKU table + Calculator */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* SKU Catalog Table */}
        <div className="rounded-xl border border-slate-200/90 bg-white xl:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-200/80 px-5 py-3.5 dark:border-slate-800">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Каталог SKU и контроль остатков
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Нажмите на строку товара, чтобы загрузить его параметры в калькулятор
              </p>
            </div>
            <span className="tabular-nums text-xs text-slate-500 dark:text-slate-400">
              Показано {filteredProducts.length} из {products.length}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200/80 bg-stone-50/70 text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                  <th className="px-3.5 py-2.5">ABC</th>
                  <th className="px-3.5 py-2.5">SKU / Товар</th>
                  <th className="px-3 py-2.5">МП</th>
                  <th className="px-3 py-2.5 text-right">Цена</th>
                  <th className="px-3 py-2.5 text-right">Себест.</th>
                  <th className="px-3 py-2.5 text-right">Выкуп</th>
                  <th className="px-3 py-2.5 text-right">Остаток</th>
                  <th className="px-3 py-2.5 text-right">Запас</th>
                  <th className="px-3.5 py-2.5 text-right">Дозаказ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800/80">
                {loading && products.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-10 text-center text-slate-400">
                      Загрузка товаров...
                    </td>
                  </tr>
                ) : filteredProducts.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-10 text-center text-slate-400">
                      Ничего не найдено по выбранным фильтрам
                    </td>
                  </tr>
                ) : (
                  filteredProducts.map((p) => {
                    const isSelected = p.id === selectedId;
                    const daysLeft = p.days_of_stock_left ?? null;
                    const isCritical = daysLeft !== null && daysLeft < 7;
                    const isWarning = daysLeft !== null && daysLeft >= 7 && daysLeft < 10;

                    return (
                      <tr
                        key={p.id}
                        onClick={() => preloadFromProduct(p)}
                        className={`cursor-pointer transition ${
                          isSelected
                            ? "bg-emerald-50/70 dark:bg-emerald-950/35"
                            : "hover:bg-stone-50/80 dark:hover:bg-slate-800/40"
                        }`}
                      >
                        <td className="px-3.5 py-2.5">
                          <span
                            className={`inline-flex h-6 w-6 items-center justify-center rounded-md text-[11px] font-bold ${abcBadgeClass(
                              p.abc_class
                            )}`}
                          >
                            {p.abc_class ?? "-"}
                          </span>
                        </td>
                        <td className="max-w-[210px] px-3.5 py-2.5">
                          <div className="truncate font-medium text-slate-900 dark:text-slate-100">
                            {p.title}
                          </div>
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                            <span className="font-mono">{p.sku}</span>
                            <span>-</span>
                            <span className="truncate">{p.category}</span>
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                              p.marketplace === "wb"
                                ? "bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300"
                                : "bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300"
                            }`}
                          >
                            {p.marketplace === "wb" ? "WB" : "Ozon"}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-medium text-slate-900 dark:text-slate-100">
                          {formatRub(p.price_rub)}
                        </td>
                        <td className="px-3 py-2.5 text-right text-slate-600 dark:text-slate-300">
                          {formatRub(p.cost_rub)}
                        </td>
                        <td className="px-3 py-2.5 text-right text-slate-600 dark:text-slate-300">
                          {formatPercent(p.buyout_pct, 0)}
                        </td>
                        <td className="px-3 py-2.5 text-right text-slate-700 dark:text-slate-200">
                          {formatNumber(p.stock_qty)} шт.
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          {daysLeft !== null ? (
                            <span
                              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                                isCritical
                                  ? "bg-rose-100 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/70 dark:text-rose-300 dark:ring-rose-900"
                                  : isWarning
                                    ? "bg-amber-100 text-amber-800 ring-1 ring-amber-200 dark:bg-amber-950/70 dark:text-amber-300 dark:ring-amber-900"
                                    : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                              }`}
                            >
                              {isCritical || isWarning ? (
                                <AlertTriangle className="h-3 w-3" />
                              ) : null}
                              {formatDecimal(daysLeft)} дн.
                            </span>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-semibold text-slate-900 dark:text-slate-100">
                          {p.restock_qty && p.restock_qty > 0
                            ? `+${formatNumber(p.restock_qty)}`
                            : "-"}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Interactive Unit Economics Calculator */}
        <div className="rounded-xl border border-slate-200/90 bg-white p-5 xl:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <Calculator className="h-4 w-4 text-[#1f6b53] dark:text-emerald-400" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Калькулятор юнит-экономики
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {selectedProduct
                  ? `${selectedProduct.sku} - ${selectedProduct.title}`
                  : "Ручной расчет юнит-экономики WB / Ozon"}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedId(null);
                setForm({
                  ...DEFAULT_CALC,
                  tax_system: workspace?.tax_system ?? "usn6",
                });
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:bg-stone-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              title="Сбросить к базовым параметрам"
            >
              <RotateCcw className="h-3 w-3" />
              Сброс
            </button>
          </div>

          {/* Tax system selector */}
          <div className="mb-4">
            <label className="mb-1.5 block text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
              Система налогообложения
            </label>
            <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-stone-100 p-1 dark:bg-slate-800">
              {TAX_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => updateField("tax_system", opt.value)}
                  className={`rounded-md py-1.5 text-xs font-semibold transition ${
                    form.tax_system === opt.value
                      ? "bg-[#1f6b53] text-white shadow-2xs dark:bg-emerald-600"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Parameters Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runCalc(form);
            }}
            className="space-y-4"
          >
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Цена продажи (₽)
                </span>
                <input
                  type="number"
                  min={0}
                  step="10"
                  value={form.price_rub}
                  onChange={(e) => updateField("price_rub", Math.max(0, parseNum(e.target.value)))}
                  className="tabular-nums w-full rounded-lg border border-slate-200 bg-stone-50/70 px-3 py-1.5 text-sm font-medium text-slate-900 focus:border-[#1f6b53] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-emerald-500"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Себестоимость (₽)
                </span>
                <input
                  type="number"
                  min={0}
                  step="10"
                  value={form.cost_rub}
                  onChange={(e) => updateField("cost_rub", Math.max(0, parseNum(e.target.value)))}
                  className="tabular-nums w-full rounded-lg border border-slate-200 bg-stone-50/70 px-3 py-1.5 text-sm font-medium text-slate-900 focus:border-[#1f6b53] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-emerald-500"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Комиссия МП (%)
                </span>
                <input
                  type="number"
                  min={0}
                  max={95}
                  step="0.5"
                  value={form.commission_pct}
                  onChange={(e) =>
                    updateField(
                      "commission_pct",
                      Math.min(95, Math.max(0, parseNum(e.target.value)))
                    )
                  }
                  className="tabular-nums w-full rounded-lg border border-slate-200 bg-stone-50/70 px-3 py-1.5 text-sm font-medium text-slate-900 focus:border-[#1f6b53] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-emerald-500"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Логистика до клиента (₽)
                </span>
                <input
                  type="number"
                  min={0}
                  step="5"
                  value={form.logistics_rub}
                  onChange={(e) =>
                    updateField("logistics_rub", Math.max(0, parseNum(e.target.value)))
                  }
                  className="tabular-nums w-full rounded-lg border border-slate-200 bg-stone-50/70 px-3 py-1.5 text-sm font-medium text-slate-900 focus:border-[#1f6b53] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-emerald-500"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Процент выкупа (%)
                </span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  step="1"
                  value={form.buyout_pct ?? 82}
                  onChange={(e) =>
                    updateField(
                      "buyout_pct",
                      Math.min(100, Math.max(1, parseNum(e.target.value, 82)))
                    )
                  }
                  className="tabular-nums w-full rounded-lg border border-slate-200 bg-stone-50/70 px-3 py-1.5 text-sm font-medium text-slate-900 focus:border-[#1f6b53] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-emerald-500"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  ДРР / Реклама (%)
                </span>
                <input
                  type="number"
                  min={0}
                  max={95}
                  step="0.5"
                  value={form.ad_drr_pct ?? 8}
                  onChange={(e) =>
                    updateField(
                      "ad_drr_pct",
                      Math.min(95, Math.max(0, parseNum(e.target.value)))
                    )
                  }
                  className="tabular-nums w-full rounded-lg border border-slate-200 bg-stone-50/70 px-3 py-1.5 text-sm font-medium text-slate-900 focus:border-[#1f6b53] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-emerald-500"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={calcLoading}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#1f6b53] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#17523f] disabled:opacity-60 dark:bg-emerald-600 dark:hover:bg-emerald-500"
              >
                <Calculator className="h-3.5 w-3.5" />
                {calcLoading ? "Расчет..." : "Пересчитать"}
              </button>

              {selectedProduct ? (
                <button
                  type="button"
                  onClick={() => void handleSaveToSku()}
                  disabled={savingSku}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-stone-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingSku ? "Сохранение..." : "Сохранить в SKU"}
                </button>
              ) : null}
            </div>
          </form>

          {calcError ? (
            <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-300">
              {calcError}
            </div>
          ) : null}

          {/* Result metrics */}
          {calcResult ? (
            <div className="mt-5 space-y-4 border-t border-slate-200/80 pt-4 dark:border-slate-800">
              <div className="grid grid-cols-2 gap-2.5 tabular-nums">
                <div
                  className={`rounded-xl border p-3 ${
                    calcResult.net_profit_rub >= 0
                      ? "border-emerald-200/90 bg-emerald-50/70 dark:border-emerald-900/70 dark:bg-emerald-950/40"
                      : "border-rose-200/90 bg-rose-50/70 dark:border-rose-900/70 dark:bg-rose-950/40"
                  }`}
                >
                  <div className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Чистая прибыль / шт.
                  </div>
                  <div
                    className={`mt-1 text-lg font-bold ${
                      calcResult.net_profit_rub >= 0
                        ? "text-[#1f6b53] dark:text-emerald-400"
                        : "text-rose-600 dark:text-rose-400"
                    }`}
                  >
                    {formatRub(calcResult.net_profit_rub, true)}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200/90 bg-stone-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Маржинальность
                  </div>
                  <div className="mt-1 text-lg font-bold text-slate-900 dark:text-white">
                    {formatPercent(calcResult.margin_pct)}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200/90 bg-stone-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    ROI на закупку
                  </div>
                  <div className="mt-1 text-lg font-bold text-slate-900 dark:text-white">
                    {formatPercent(calcResult.roi_pct)}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200/90 bg-stone-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Точка безубыточности
                  </div>
                  <div className="mt-1 text-lg font-bold text-slate-900 dark:text-white">
                    {formatRub(calcResult.breakeven_price_rub)}
                  </div>
                </div>
              </div>

              <CostBreakdownBar result={calcResult} />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
