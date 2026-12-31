import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  FileSpreadsheet,
  Play,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { api, ApiError } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import type { PriceListImportResponse, ProductItem } from "../lib/types";
import { formatPercent, formatRub } from "../lib/format";

interface ParsedPreviewRow {
  lineNumber: number;
  sku: string;
  newCost: number;
  matchedProduct: ProductItem | null;
  estimatedDeltaPct: number | null;
}

const FALLBACK_SAMPLE_CSV = `sku,cost_rub
WB-HUD-001,1120
WB-LEG-002,565
WB-TSH-003,395
WB-CRE-004,260
OZ-SER-007,295
OZ-PWR-010,1150
OZ-EAR-012,1340
SUP-NEW-999,690`;

function parseCsvPreview(raw: string, productBySku: Map<string, ProductItem>): ParsedPreviewRow[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const rows: ParsedPreviewRow[] = [];
  lines.forEach((line, idx) => {
    const delimiter = line.includes(";") ? ";" : ",";
    const parts = line.split(delimiter).map((part) => part.trim().replace(/^"|"$/g, ""));
    if (parts.length < 2) return;

    const first = parts[0];
    const second = parts[1].replace(",", ".").replace(/\s+/g, "");
    const costVal = Number(second);

    // Skip header line
    if (
      idx === 0 &&
      (first.toLowerCase() === "sku" ||
        first.toLowerCase() === "артикул" ||
        !Number.isFinite(costVal))
    ) {
      return;
    }

    if (!first || !Number.isFinite(costVal) || costVal < 0) return;

    const matched = productBySku.get(first.toLowerCase()) ?? null;
    const estDelta =
      matched && matched.cost_rub > 0
        ? ((costVal - matched.cost_rub) / matched.cost_rub) * 100
        : null;

    rows.push({
      lineNumber: idx + 1,
      sku: first,
      newCost: costVal,
      matchedProduct: matched,
      estimatedDeltaPct: estDelta,
    });
  });

  return rows;
}

export default function PriceListsPage() {
  const { pushToast } = useAuth();
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [csvText, setCsvText] = useState<string>("");
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [applying, setApplying] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PriceListImportResponse | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadCatalog = useCallback(async () => {
    try {
      const list = await api.getProducts();
      setProducts(list);
    } catch {
      // catalog preview is optional, import endpoint still validates on server
    }
  }, []);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const productBySku = useMemo(() => {
    const map = new Map<string, ProductItem>();
    for (const p of products) {
      map.set(p.sku.trim().toLowerCase(), p);
    }
    return map;
  }, [products]);

  const previewRows = useMemo(
    () => parseCsvPreview(csvText, productBySku),
    [csvText, productBySku]
  );

  const matchedPreviewCount = useMemo(
    () => previewRows.filter((r) => r.matchedProduct !== null).length,
    [previewRows]
  );

  const handleLoadSample = () => {
    setError(null);
    setResult(null);
    setSelectedFileName("supplier_pricelist_demo.csv");
    if (products.length >= 4) {
      const sampleLines = ["sku,cost_rub"];
      const multipliers = [0.95, 1.04, 0.96, 1.06, 0.94, 1.05, 0.93];
      products.slice(0, 7).forEach((p, idx) => {
        const mult = multipliers[idx % multipliers.length];
        const nextCost = Math.max(10, Math.round((p.cost_rub * mult) / 5) * 5);
        sampleLines.push(`${p.sku},${nextCost}`);
      });
      sampleLines.push("SUP-NEW-999,690");
      setCsvText(sampleLines.join("\n"));
    } else {
      setCsvText(FALLBACK_SAMPLE_CSV);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setResult(null);
    setSelectedFileName(file.name);

    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === "string" ? reader.result : "";
      setCsvText(text);
    };
    reader.onerror = () => {
      setError("Не удалось прочитать выбранный CSV-файл");
    };
    reader.readAsText(file, "utf-8");
  };

  const handleApplyImport = async () => {
    if (!csvText.trim()) {
      setError("Вставьте CSV-прайс или загрузите файл перед применением");
      return;
    }
    setApplying(true);
    setError(null);
    try {
      const res = await api.importPriceList(csvText);
      setResult(res);
      await loadCatalog();
      pushToast({
        severity: res.updated_count > 0 ? "success" : "warning",
        title: "Прайс-лист обработан",
        message: `Обновлено SKU: ${res.updated_count}, не найдено строк: ${res.unmatched_rows.length}`,
      });
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Ошибка импорта прайс-листа";
      setError(msg);
      pushToast({ severity: "critical", title: "Ошибка импорта", message: msg });
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Importer Card */}
      <div className="rounded-xl border border-slate-200/90 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-[#1f6b53] dark:text-emerald-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Импорт прайс-листов поставщика (CSV)
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Обновляйте закупочную себестоимость SKU в 1 клик - поддерживаются разделители{" "}
              <code className="font-mono">,</code> и <code className="font-mono">;</code> в формате{" "}
              <code className="font-mono">sku,cost_rub</code>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleLoadSample}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-[#1f6b53] transition hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-950"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Загрузить пример прайса</span>
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv,text/plain"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-stone-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Выбрать .csv файл</span>
            </button>

            {csvText ? (
              <button
                type="button"
                onClick={() => {
                  setCsvText("");
                  setSelectedFileName(null);
                  setResult(null);
                  setError(null);
                  if (fileInputRef.current) fileInputRef.current.value = "";
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-500 transition hover:border-rose-200 hover:text-rose-600 dark:border-slate-700 dark:text-slate-400"
                title="Очистить"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left: CSV editor */}
          <div className="lg:col-span-5">
            <div className="mb-1.5 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span>CSV-содержимое {selectedFileName ? `(${selectedFileName})` : ""}</span>
              <span className="tabular-nums">Распознано строк: {previewRows.length}</span>
            </div>
            <textarea
              rows={11}
              value={csvText}
              onChange={(e) => {
                setCsvText(e.target.value);
                setError(null);
              }}
              placeholder={"sku,cost_rub\nWB-HUD-001,1120\nOZ-SER-007,295"}
              className="w-full rounded-xl border border-slate-200 bg-stone-50/70 p-3 font-mono text-xs leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-[#1f6b53] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />

            <div className="mt-3 flex items-center justify-between gap-3">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {previewRows.length > 0 ? (
                  <span className="tabular-nums">
                    Совпадений с каталогом:{" "}
                    <strong className="text-slate-900 dark:text-white">
                      {matchedPreviewCount} из {previewRows.length}
                    </strong>
                  </span>
                ) : (
                  <span>Вставьте строки CSV или нажмите «Загрузить пример прайса»</span>
                )}
              </div>

              <button
                type="button"
                onClick={() => void handleApplyImport()}
                disabled={applying || !csvText.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1f6b53] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#17523f] disabled:opacity-50 dark:bg-emerald-600 dark:hover:bg-emerald-500"
              >
                <Play className="h-3.5 w-3.5" />
                <span>
                  {applying ? "Применяем..." : "Применить к себестоимости SKU"}
                </span>
              </button>
            </div>
          </div>

          {/* Right: Live preview table */}
          <div className="flex flex-col rounded-xl border border-slate-200/80 bg-stone-50/40 lg:col-span-7 dark:border-slate-800 dark:bg-slate-950/40">
            <div className="flex items-center justify-between border-b border-slate-200/80 px-4 py-2.5 dark:border-slate-800">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Предпросмотр разобранных строк
              </span>
              <span className="tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                До применения в БД
              </span>
            </div>

            {previewRows.length === 0 ? (
              <div className="flex flex-1 items-center justify-center p-8 text-center text-xs text-slate-400">
                Здесь появится таблица предпросмотра с расчетом изменения себестоимости
              </div>
            ) : (
              <div className="max-h-72 overflow-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200/70 bg-stone-100/70 text-[10px] font-semibold tracking-wide text-slate-500 uppercase dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                      <th className="px-3.5 py-2">SKU</th>
                      <th className="px-3 py-2">Товар в каталоге</th>
                      <th className="px-3 py-2 text-right">Текущая</th>
                      <th className="px-3 py-2 text-right">Новая</th>
                      <th className="px-3.5 py-2 text-right">Δ%</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800/80">
                    {previewRows.map((row) => (
                      <tr key={`${row.lineNumber}-${row.sku}`}>
                        <td className="px-3.5 py-2 font-mono font-medium text-slate-900 dark:text-slate-100">
                          {row.sku}
                        </td>
                        <td className="max-w-[200px] truncate px-3 py-2 text-slate-600 dark:text-slate-300">
                          {row.matchedProduct ? (
                            row.matchedProduct.title
                          ) : (
                            <span className="text-amber-600 dark:text-amber-400">
                              Не найден в каталоге
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right text-slate-500 dark:text-slate-400">
                          {row.matchedProduct ? formatRub(row.matchedProduct.cost_rub) : "-"}
                        </td>
                        <td className="px-3 py-2 text-right font-semibold text-slate-900 dark:text-white">
                          {formatRub(row.newCost)}
                        </td>
                        <td className="px-3.5 py-2 text-right font-semibold">
                          {row.estimatedDeltaPct !== null ? (
                            <span
                              className={
                                row.estimatedDeltaPct < 0
                                  ? "text-[#1f6b53] dark:text-emerald-400"
                                  : row.estimatedDeltaPct > 0
                                    ? "text-rose-600 dark:text-rose-400"
                                    : "text-slate-400"
                              }
                            >
                              {row.estimatedDeltaPct > 0 ? "+" : ""}
                              {formatPercent(row.estimatedDeltaPct)}
                            </span>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {error ? (
          <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-300">
            {error}
          </div>
        ) : null}
      </div>

      {/* Applied Diff Result */}
      {result ? (
        <div className="rounded-xl border border-slate-200/90 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 px-5 py-4 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-[#1f6b53] dark:text-emerald-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Результат обновления себестоимости (Diff)
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
              <span className="rounded-md bg-emerald-50 px-2.5 py-1 font-semibold text-[#1f6b53] dark:bg-emerald-950/60 dark:text-emerald-400">
                Обновлено: {result.updated_count} SKU
              </span>
              <span
                className={`rounded-md px-2.5 py-1 font-semibold ${
                  result.unmatched_rows.length > 0
                    ? "bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                    : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                }`}
              >
                Не найдено: {result.unmatched_rows.length}
              </span>
            </div>
          </div>

          {/* Diff Table */}
          {result.changes.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200/80 bg-stone-50/70 text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    <th className="px-5 py-3">SKU</th>
                    <th className="px-4 py-3">Товар</th>
                    <th className="px-4 py-3 text-right">Было</th>
                    <th className="px-4 py-3 text-right">Стало</th>
                    <th className="px-5 py-3 text-right">Δ%</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800/80">
                  {result.changes.map((ch) => (
                    <tr
                      key={ch.sku}
                      className="transition hover:bg-stone-50/80 dark:hover:bg-slate-800/40"
                    >
                      <td className="px-5 py-3 font-mono font-semibold text-slate-900 dark:text-white">
                        {ch.sku}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                        {ch.title ?? productBySku.get(ch.sku.toLowerCase())?.title ?? "-"}
                      </td>
                      <td className="px-4 py-3 text-right text-slate-500 dark:text-slate-400">
                        {formatRub(ch.old_cost, true)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-slate-900 dark:text-white">
                        {formatRub(ch.new_cost, true)}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <span
                          className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            ch.delta_pct < 0
                              ? "bg-emerald-50 text-[#1f6b53] dark:bg-emerald-950/60 dark:text-emerald-400"
                              : ch.delta_pct > 0
                                ? "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                                : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                          }`}
                        >
                          {ch.delta_pct > 0 ? "+" : ""}
                          {formatPercent(ch.delta_pct)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="px-5 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              Ни один SKU не был обновлен - проверьте коды артикулов в прайс-листе
            </div>
          )}

          {/* Unmatched rows section */}
          {result.unmatched_rows.length > 0 ? (
            <div className="border-t border-slate-200/80 bg-amber-50/50 px-5 py-4 dark:border-slate-800 dark:bg-amber-950/20">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
                <AlertCircle className="h-4 w-4" />
                <span>Несопоставленные строки ({result.unmatched_rows.length})</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {result.unmatched_rows.map((row, idx) => (
                  <span
                    key={`${row}-${idx}`}
                    className="rounded-md border border-amber-200 bg-white px-2.5 py-1 font-mono text-[11px] text-amber-900 dark:border-amber-900 dark:bg-slate-900 dark:text-amber-200"
                  >
                    {row}
                  </span>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
