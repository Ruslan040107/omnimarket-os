import React, { useCallback, useEffect, useState } from "react";
import {
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Key,
  Plus,
  QrCode,
  Terminal,
  Trash2,
} from "lucide-react";
import { api, ApiError } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import type {
  ApiKeyCreated,
  ApiKeyItem,
  BillingInvoice,
  BillingPlan,
  PlanCode,
} from "../lib/types";
import { formatDateTime, formatRub, planLabel } from "../lib/format";

const FALLBACK_PLANS: BillingPlan[] = [
  {
    code: "free",
    name: "Free",
    price_rub: 0,
    description: "Базовая аналитика для старта на WB или Ozon",
    features: [
      "1 кабинет маркетплейса",
      "До 30 активных SKU",
      "Калькулятор юнит-экономики",
      "История P&L за 30 дней",
    ],
  },
  {
    code: "pro",
    name: "Pro",
    price_rub: 1990,
    description: "Полный контроль прибыли, конкурентов и отзывов",
    features: [
      "До 5 кабинетов WB и Ozon",
      "Безлимит SKU и ABC-анализ",
      "Радар конкурентов и алерты в реальном времени",
      "ИИ-аналитик (Zero-Hallucination) и автоответы",
      "Доступ к Python SDK и API-ключам",
    ],
  },
  {
    code: "agency",
    name: "Agency",
    price_rub: 4990,
    description: "Для команд, агентств и крупных брендов",
    features: [
      "Неограниченно кабинетов и SKU",
      "Роли команды (Owner / Manager / Analyst)",
      "Приоритетный мониторинг конкурентов",
      "Расширенные лимиты API и Webhooks",
    ],
  },
];

function resolvePlanCode(plan: BillingPlan): PlanCode {
  return plan.code;
}

function extractSecretKey(created: ApiKeyCreated): string {
  return created.api_key ?? "";
}

export default function BillingKeysPage() {
  const { workspace, refreshMe, pushToast } = useAuth();
  const [plans, setPlans] = useState<BillingPlan[]>(FALLBACK_PLANS);
  const [invoices, setInvoices] = useState<BillingInvoice[]>([]);
  const [apiKeys, setApiKeys] = useState<ApiKeyItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [creatingPlan, setCreatingPlan] = useState<PlanCode | null>(null);
  const [confirmingId, setConfirmingId] = useState<number | null>(null);
  const [activeInvoice, setActiveInvoice] = useState<BillingInvoice | null>(null);

  const [newKeyName, setNewKeyName] = useState("");
  const [creatingKey, setCreatingKey] = useState(false);
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [plansRes, invoicesRes, keysRes] = await Promise.all([
        api.getBillingPlans().catch(() => FALLBACK_PLANS),
        api.getBillingInvoices().catch(() => [] as BillingInvoice[]),
        api.getApiKeys().catch(() => [] as ApiKeyItem[]),
      ]);
      if (plansRes.length > 0) setPlans(plansRes);
      setInvoices(invoicesRes);
      setApiKeys(keysRes);
      const pending = invoicesRes.find((inv) => inv.status === "pending");
      if (pending) setActiveInvoice(pending);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Не удалось загрузить биллинг");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const copyText = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleGenerateInvoice = async (planCode: PlanCode) => {
    setCreatingPlan(planCode);
    setError(null);
    try {
      const inv = await api.createBillingInvoice(planCode);
      setInvoices((prev) => [inv, ...prev]);
      setActiveInvoice(inv);
      pushToast({
        severity: "info",
        title: "Счет СБП сформирован",
        message: `Счет #${inv.id} на ${formatRub(inv.amount_rub)} готов к оплате.`,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Не удалось создать счет");
    } finally {
      setCreatingPlan(null);
    }
  };

  const handleConfirmInvoice = async (invoiceId: number) => {
    setConfirmingId(invoiceId);
    setError(null);
    try {
      const res = await api.confirmBillingInvoice(invoiceId);
      const paid = res.invoice;
      setInvoices((prev) => prev.map((inv) => (inv.id === invoiceId ? paid : inv)));
      if (activeInvoice?.id === invoiceId) {
        setActiveInvoice(paid);
      }
      await refreshMe();
      pushToast({
        severity: "success",
        title: "Оплата СБП подтверждена",
        message: `Тариф обновлен до ${planLabel(res.workspace_plan ?? paid.plan)}.`,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Не удалось подтвердить оплату");
    } finally {
      setConfirmingId(null);
    }
  };

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKeyName.trim()) return;
    setCreatingKey(true);
    setError(null);
    try {
      const created = await api.createApiKey(newKeyName.trim());
      const secret = extractSecretKey(created);
      setRevealedKey(secret || `${created.key_prefix}...`);
      setApiKeys((prev) => [created, ...prev]);
      setNewKeyName("");
      pushToast({
        severity: "success",
        title: "API-ключ создан",
        message: "Скопируйте ключ сейчас - повторно он показан не будет.",
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Не удалось создать API-ключ");
    } finally {
      setCreatingKey(false);
    }
  };

  const handleDeleteKey = async (keyItem: ApiKeyItem) => {
    if (!window.confirm(`Отозвать API-ключ "${keyItem.name}"?`)) return;
    try {
      await api.deleteApiKey(keyItem.id);
      setApiKeys((prev) => prev.filter((k) => k.id !== keyItem.id));
      pushToast({
        severity: "info",
        title: "Ключ отозван",
        message: `API-ключ "${keyItem.name}" деактивирован.`,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Не удалось удалить ключ");
    }
  };

  const currentPlan = workspace?.plan ?? "free";

  return (
    <div className="space-y-6">
      {error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      ) : null}

      {/* Tariff plans */}
      <div>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CreditCard className="h-4 w-4 text-[#1f6b53] dark:text-emerald-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Тарифные планы и оплата через СБП
            </h2>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Текущий тариф:{" "}
            <strong className="font-semibold text-[#1f6b53] dark:text-emerald-400">
              {planLabel(currentPlan)}
            </strong>
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {plans.map((plan) => {
            const code = resolvePlanCode(plan);
            const isCurrent = currentPlan === code;
            const isPro = code === "pro";

            return (
              <div
                key={code}
                className={`flex flex-col justify-between rounded-xl border p-5 transition ${
                  isCurrent
                    ? "border-[#1f6b53] bg-emerald-50/30 ring-1 ring-[#1f6b53]/30 dark:border-emerald-500 dark:bg-emerald-950/20"
                    : "border-slate-200/90 bg-white dark:border-slate-800 dark:bg-slate-900"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">
                      {plan.name}
                    </h3>
                    {isCurrent ? (
                      <span className="rounded-md bg-[#1f6b53] px-2 py-0.5 text-[10px] font-semibold text-white uppercase dark:bg-emerald-600">
                        Активен
                      </span>
                    ) : isPro ? (
                      <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-[#1f6b53] uppercase dark:bg-emerald-950/70 dark:text-emerald-400">
                        Популярный
                      </span>
                    ) : null}
                  </div>

                  <div className="mt-3 flex items-baseline gap-1 tabular-nums">
                    <span className="text-2xl font-bold text-slate-900 dark:text-white">
                      {plan.price_rub === 0 ? "0 ₽" : formatRub(plan.price_rub)}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {plan.price_rub === 0 ? "навсегда" : "/ мес"}
                    </span>
                  </div>

                  {plan.description ? (
                    <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                      {plan.description}
                    </p>
                  ) : null}

                  <ul className="mt-4 space-y-2 border-t border-slate-100 pt-4 text-xs text-slate-700 dark:border-slate-800 dark:text-slate-300">
                    {(plan.features ?? []).map((f) => (
                      <li key={f} className="flex items-start gap-2">
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#1f6b53] dark:text-emerald-400" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  disabled={isCurrent || creatingPlan === code || plan.price_rub === 0}
                  onClick={() => void handleGenerateInvoice(code)}
                  className={`mt-5 w-full rounded-lg px-4 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                    isPro
                      ? "bg-[#1f6b53] text-white hover:bg-[#17523f] dark:bg-emerald-600 dark:hover:bg-emerald-500"
                      : "border border-slate-200 bg-white text-slate-900 hover:bg-stone-50 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:hover:bg-slate-700"
                  }`}
                >
                  {isCurrent
                    ? "Текущий тариф"
                    : plan.price_rub === 0
                      ? "Базовый план"
                      : creatingPlan === code
                        ? "Формируем счет..."
                        : `Оплатить через СБП (${formatRub(plan.price_rub)})`}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Active SBP Invoice + Invoice History */}
      {activeInvoice || invoices.length > 0 ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {activeInvoice ? (
            <div className="rounded-xl border border-emerald-200 bg-white p-5 dark:border-emerald-900/70 dark:bg-slate-900">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <QrCode className="h-4 w-4 text-[#1f6b53] dark:text-emerald-400" />
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Счет СБП #{activeInvoice.id}
                  </h3>
                </div>
                <span
                  className={`rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase ${
                    activeInvoice.status === "paid"
                      ? "bg-emerald-50 text-[#1f6b53] dark:bg-emerald-950/70 dark:text-emerald-400"
                      : "bg-amber-50 text-amber-700 dark:bg-amber-950/70 dark:text-amber-400"
                  }`}
                >
                  {activeInvoice.status === "paid" ? "Оплачен" : "Ожидает оплаты"}
                </span>
              </div>

              <div className="mt-3 flex items-center justify-between rounded-lg bg-stone-50 px-3 py-2 text-xs dark:bg-slate-950">
                <span className="text-slate-500">Тариф {planLabel(activeInvoice.plan)}</span>
                <span className="tabular-nums font-bold text-slate-900 dark:text-white">
                  {formatRub(activeInvoice.amount_rub)}
                </span>
              </div>

              <div className="mt-3 rounded-lg border border-slate-200 bg-stone-50 p-3 dark:border-slate-800 dark:bg-slate-950">
                <div className="mb-1 flex items-center justify-between text-[11px] text-slate-500">
                  <span>СБП QR Payload</span>
                  <button
                    type="button"
                    onClick={() => void copyText(activeInvoice.sbp_qr_payload, "sbp")}
                    className="inline-flex items-center gap-1 font-medium text-[#1f6b53] hover:underline dark:text-emerald-400"
                  >
                    {copiedId === "sbp" ? (
                      <>
                        <Check className="h-3 w-3" /> Скопировано
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" /> Копировать
                      </>
                    )}
                  </button>
                </div>
                <div className="break-all font-mono text-[11px] text-slate-700 dark:text-slate-300">
                  {activeInvoice.sbp_qr_payload}
                </div>
              </div>

              {activeInvoice.status === "pending" ? (
                <button
                  type="button"
                  disabled={confirmingId === activeInvoice.id}
                  onClick={() => void handleConfirmInvoice(activeInvoice.id)}
                  className="mt-4 w-full rounded-lg bg-[#1f6b53] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#17523f] disabled:opacity-50 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                >
                  {confirmingId === activeInvoice.id
                    ? "Подтверждение..."
                    : "Подтвердить оплату (тест СБП)"}
                </button>
              ) : null}
            </div>
          ) : null}

          <div
            className={`rounded-xl border border-slate-200/90 bg-white dark:border-slate-800 dark:bg-slate-900 ${
              activeInvoice ? "lg:col-span-2" : "lg:col-span-3"
            }`}
          >
            <div className="border-b border-slate-200/80 px-5 py-3.5 dark:border-slate-800">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                История счетов СБП
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200/80 bg-stone-50/70 text-[11px] font-semibold text-slate-500 uppercase dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    <th className="px-4 py-2.5">Счет</th>
                    <th className="px-4 py-2.5">Тариф</th>
                    <th className="px-4 py-2.5 text-right">Сумма</th>
                    <th className="px-4 py-2.5">Статус</th>
                    <th className="px-4 py-2.5 text-right">Действие</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800/80">
                  {invoices.map((inv) => (
                    <tr key={inv.id}>
                      <td className="px-4 py-2.5 font-mono text-slate-700 dark:text-slate-300">
                        #{inv.id}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                        {planLabel(inv.plan)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold text-slate-900 dark:text-slate-100">
                        {formatRub(inv.amount_rub)}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase ${
                            inv.status === "paid"
                              ? "bg-emerald-50 text-[#1f6b53] dark:bg-emerald-950/70 dark:text-emerald-400"
                              : "bg-amber-50 text-amber-700 dark:bg-amber-950/70 dark:text-amber-400"
                          }`}
                        >
                          {inv.status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {inv.status === "pending" ? (
                          <button
                            type="button"
                            disabled={confirmingId === inv.id}
                            onClick={() => void handleConfirmInvoice(inv.id)}
                            className="font-semibold text-[#1f6b53] hover:underline dark:text-emerald-400"
                          >
                            Подтвердить
                          </button>
                        ) : (
                          <span className="text-slate-400">{formatDateTime(inv.paid_at)}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}

      {/* API Keys & Python SDK */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200/90 bg-white p-5 lg:col-span-2 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Key className="h-4 w-4 text-[#1f6b53] dark:text-emerald-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                API-ключи для Python SDK и интеграций
              </h2>
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Заголовок <code className="font-mono">X-API-Key</code>
            </span>
          </div>

          {revealedKey ? (
            <div className="mb-4 rounded-xl border border-emerald-300 bg-emerald-50/70 p-4 dark:border-emerald-800 dark:bg-emerald-950/40">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#1f6b53] dark:text-emerald-300">
                  Новый ключ создан - сохраните его сейчас (показывается 1 раз)
                </span>
                <button
                  type="button"
                  onClick={() => void copyText(revealedKey, "new-key")}
                  className="inline-flex items-center gap-1 rounded-md bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 shadow-2xs hover:bg-stone-50 dark:bg-slate-900 dark:text-slate-100"
                >
                  {copiedId === "new-key" ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" /> Скопировано
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" /> Копировать ключ
                    </>
                  )}
                </button>
              </div>
              <div className="mt-2 break-all rounded-lg bg-white px-3 py-2 font-mono text-xs font-semibold text-slate-900 dark:bg-slate-950 dark:text-emerald-300">
                {revealedKey}
              </div>
            </div>
          ) : null}

          <form onSubmit={handleCreateKey} className="mb-4 flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              required
              value={newKeyName}
              onChange={(e) => setNewKeyName(e.target.value)}
              placeholder="Название ключа (например, 1C выгрузка или Python BI)"
              className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#1f6b53] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={creatingKey}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1f6b53] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#17523f] disabled:opacity-50 dark:bg-emerald-600 dark:hover:bg-emerald-500"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{creatingKey ? "Создание..." : "Создать ключ"}</span>
            </button>
          </form>

          {loading ? (
            <div className="py-6 text-center text-xs text-slate-400">Загрузка ключей...</div>
          ) : apiKeys.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
              Активных API-ключей пока нет
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200/80 text-[11px] font-semibold text-slate-500 uppercase dark:border-slate-800 dark:text-slate-400">
                    <th className="py-2 pr-3">Название</th>
                    <th className="py-2 pr-3">Префикс</th>
                    <th className="py-2 pr-3">Создан</th>
                    <th className="py-2 text-right">Отозвать</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800/80">
                  {apiKeys.map((k) => (
                    <tr key={k.id}>
                      <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-slate-100">
                        {k.name}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-slate-600 dark:text-slate-300">
                        {k.key_prefix}••••••••
                      </td>
                      <td className="py-2.5 pr-3 text-slate-400">
                        {formatDateTime(k.created_at)}
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => void handleDeleteKey(k)}
                          className="rounded-md p-1 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                          title="Удалить ключ"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Python SDK Quickstart */}
        <div className="rounded-xl border border-slate-200/90 bg-slate-900 p-5 text-slate-100 dark:border-slate-800">
          <div className="mb-3 flex items-center gap-2">
            <Terminal className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-semibold">Python SDK Quickstart</h3>
          </div>
          <p className="text-xs leading-relaxed text-slate-400">
            Подключите автоматическую выгрузку P&amp;L, калькулятор юнит-экономики и ИИ-аналитика
            в свои скрипты за 5 строк кода.
          </p>
          <pre className="mt-3 overflow-x-auto rounded-lg bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-emerald-300">
{`from omnimarket_sdk import OmniMarketClient

client = OmniMarketClient(
    base_url="http://127.0.0.1:8000",
    api_key="${revealedKey ?? "om_live_your_key"}",
)

summary = client.overview(days=30)
print(summary["kpis"]["net_profit_rub"])`}
          </pre>
        </div>
      </div>
    </div>
  );
}
