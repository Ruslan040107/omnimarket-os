import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Database,
  Download,
  FileSpreadsheet,
  MessageSquareText,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
} from "lucide-react";
import { api, ApiError } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import type {
  AiSessionItem,
  Marketplace,
  ProductItem,
  ReviewItem,
  SeoGenerateResponse,
} from "../lib/types";
import { formatDateTime } from "../lib/format";

type AiTab = "copilot" | "seo" | "reviews";
type ReviewFilter = "all" | "negative" | "positive" | "unreplied";

const QUICK_PROMPTS = [
  "Какие товары тянут прибыль вниз?",
  "Где критические остатки на 7 дней?",
  "Оцени ДРР и демпинг конкурентов",
];

const HIGHLIGHT_TAGS = ["брак", "доставка", "упаковка", "размер", "качество"];

function escapeCsvCell(val: string | number | null | undefined): string {
  const s = val === null || val === undefined ? "" : String(val);
  if (s.includes(",") || s.includes('"') || s.includes("\n") || s.includes(";")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export default function AiCopilotReviewsPage() {
  const { pushToast } = useAuth();
  const [activeTab, setActiveTab] = useState<AiTab>("copilot");

  // Shared products list (for SEO SKU picker)
  const [products, setProducts] = useState<ProductItem[]>([]);

  // --- Tab 1: AI Copilot ---
  const [sessions, setSessions] = useState<AiSessionItem[]>([]);
  const [copilotLoading, setCopilotLoading] = useState<boolean>(true);
  const [asking, setAsking] = useState<boolean>(false);
  const [question, setQuestion] = useState<string>("");
  const [days, setDays] = useState<number>(30);
  const [expandedCitations, setExpandedCitations] = useState<Record<number, boolean>>({});
  const [copilotError, setCopilotError] = useState<string | null>(null);

  // --- Tab 2: SEO Generator ---
  const [seoProductId, setSeoProductId] = useState<string>("");
  const [seoTitle, setSeoTitle] = useState<string>("");
  const [seoCategory, setSeoCategory] = useState<string>("Одежда");
  const [seoMarketplace, setSeoMarketplace] = useState<Marketplace>("wb");
  const [seoFeatures, setSeoFeatures] = useState<string>("");
  const [seoAudience, setSeoAudience] = useState<string>("");
  const [seoLoading, setSeoLoading] = useState<boolean>(false);
  const [seoResult, setSeoResult] = useState<SeoGenerateResponse | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // --- Tab 3: Reviews ---
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [reviewsLoading, setReviewsLoading] = useState<boolean>(true);
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>("all");
  const [tagFilter, setTagFilter] = useState<string>("");
  const [batchReplying, setBatchReplying] = useState<boolean>(false);
  const [replyingId, setReplyingId] = useState<number | null>(null);

  const loadInitialData = useCallback(async () => {
    setCopilotLoading(true);
    setReviewsLoading(true);
    try {
      const [historyRes, productsRes, reviewsRes] = await Promise.all([
        api.getCopilotHistory().catch(() => [] as AiSessionItem[]),
        api.getProducts().catch(() => [] as ProductItem[]),
        api.getReviews().catch(() => [] as ReviewItem[]),
      ]);
      // Sort history oldest -> newest for natural chat reading
      const ordered = [...historyRes].reverse();
      setSessions(ordered);
      setProducts(productsRes);
      setReviews(reviewsRes);
    } finally {
      setCopilotLoading(false);
      setReviewsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInitialData();
  }, [loadInitialData]);

  // --- Copilot handlers ---
  const handleAsk = async (promptText?: string) => {
    const q = (promptText ?? question).trim();
    if (q.length < 2 || asking) return;
    setAsking(true);
    setCopilotError(null);
    if (!promptText) {
      setQuestion("");
    }
    try {
      const res = await api.askCopilot({ question: q, days });
      const newSession: AiSessionItem = {
        id: res.session_id,
        session_id: res.session_id,
        question: res.question,
        answer: res.answer,
        verified: res.verified,
        citations: res.citations ?? [],
        created_at: res.created_at ?? new Date().toISOString(),
      };
      setSessions((prev) => [...prev, newSession]);
      setExpandedCitations((prev) => ({ ...prev, [newSession.id]: true }));
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Не удалось получить ответ ИИ-аналитика";
      setCopilotError(msg);
      pushToast({ severity: "critical", title: "Ошибка ИИ-аналитика", message: msg });
    } finally {
      setAsking(false);
    }
  };

  const toggleCitations = (id: number) => {
    setExpandedCitations((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  // --- SEO handlers ---
  const handleSelectSeoSku = (rawId: string) => {
    setSeoProductId(rawId);
    if (!rawId) return;
    const found = products.find((p) => p.id === Number(rawId));
    if (found) {
      setSeoTitle(found.title);
      setSeoCategory(found.category);
      setSeoMarketplace(found.marketplace);
    }
  };

  const handleGenerateSeo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!seoProductId && !seoTitle.trim()) {
      pushToast({
        severity: "warning",
        title: "Укажите товар",
        message: "Выберите SKU из списка или введите название товара",
      });
      return;
    }
    setSeoLoading(true);
    try {
      const parsedFeatures = seoFeatures
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await api.generateSeo({
        product_id: seoProductId ? Number(seoProductId) : null,
        title: seoTitle.trim() || undefined,
        category: seoCategory.trim() || undefined,
        marketplace: seoMarketplace,
        features: parsedFeatures.length > 0 ? parsedFeatures : undefined,
        target_audience: seoAudience.trim() || undefined,
      });
      setSeoResult(res);
    } catch (err) {
      pushToast({
        severity: "critical",
        title: "Ошибка SEO-генерации",
        message: err instanceof ApiError ? err.message : "Не удалось сгенерировать карточку",
      });
    } finally {
      setSeoLoading(false);
    }
  };

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    } catch {
      pushToast({
        severity: "warning",
        title: "Буфер обмена недоступен",
        message: "Выделите текст и скопируйте вручную",
      });
    }
  };

  // --- Reviews handlers ---
  const reviewCounts = useMemo(() => {
    const negative = reviews.filter((r) => r.sentiment === "negative").length;
    const positive = reviews.filter((r) => r.sentiment === "positive").length;
    const unreplied = reviews.filter((r) => !r.reply_text).length;
    return { all: reviews.length, negative, positive, unreplied };
  }, [reviews]);

  const filteredReviews = useMemo(() => {
    return reviews.filter((r) => {
      if (reviewFilter === "negative" && r.sentiment !== "negative") return false;
      if (reviewFilter === "positive" && r.sentiment !== "positive") return false;
      if (reviewFilter === "unreplied" && Boolean(r.reply_text)) return false;
      if (tagFilter && !(r.tags ?? []).includes(tagFilter)) return false;
      return true;
    });
  }, [reviews, reviewFilter, tagFilter]);

  const handleBatchReplyAll = async () => {
    setBatchReplying(true);
    try {
      const res = await api.batchReplyReviews();
      const updatedMap = new Map((res.reviews ?? []).map((item) => [item.id, item]));
      setReviews((prev) => prev.map((r) => updatedMap.get(r.id) ?? r));
      const count = res.replied_count ?? res.updated_count ?? updatedMap.size;
      pushToast({
        severity: "success",
        title: "Автоответы сгенерированы",
        message:
          count > 0
            ? `Подготовлены ответы на ${count} неотвеченных отзывов`
            : "Все отзывы уже имеют ответы",
      });
    } catch (err) {
      pushToast({
        severity: "critical",
        title: "Ошибка автоответов",
        message: err instanceof ApiError ? err.message : "Не удалось сгенерировать ответы",
      });
    } finally {
      setBatchReplying(false);
    }
  };

  const handleReplySingle = async (reviewId: number) => {
    setReplyingId(reviewId);
    try {
      const res = await api.batchReplyReviews([reviewId]);
      const updated = res.reviews?.[0];
      if (updated) {
        setReviews((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      }
    } catch (err) {
      pushToast({
        severity: "critical",
        title: "Ошибка генерации ответа",
        message: err instanceof ApiError ? err.message : "Не удалось сгенерировать ответ",
      });
    } finally {
      setReplyingId(null);
    }
  };

  const handleExportCsv = () => {
    const header = [
      "id",
      "sku",
      "product_title",
      "marketplace",
      "author_name",
      "rating",
      "sentiment",
      "tags",
      "text",
      "reply_text",
      "created_at",
    ];
    const rows = filteredReviews.map((r) => [
      r.id,
      r.sku ?? "",
      r.product_title ?? "",
      r.marketplace,
      r.author_name,
      r.rating,
      r.sentiment,
      (r.tags ?? []).join("|"),
      r.text,
      r.reply_text ?? "",
      r.created_at,
    ]);
    const csvBody =
      "\uFEFF" +
      [header, ...rows]
        .map((line) => line.map((cell) => escapeCsvCell(cell)).join(","))
        .join("\r\n");

    const blob = new Blob([csvBody], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `omnimarket-reviews-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const sentimentBadge = (s: ReviewItem["sentiment"]) => {
    if (s === "positive") {
      return {
        label: "Позитив",
        cls: "bg-emerald-50 text-[#1f6b53] dark:bg-emerald-950/60 dark:text-emerald-400",
      };
    }
    if (s === "negative") {
      return {
        label: "Негатив",
        cls: "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300",
      };
    }
    return {
      label: "Нейтральный",
      cls: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
    };
  };

  const tagClass = (tag: string) => {
    if (tag === "брак") {
      return "bg-rose-50 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-900";
    }
    if (tag === "доставка" || tag === "упаковка") {
      return "bg-amber-50 text-amber-800 ring-1 ring-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-900";
    }
    return "bg-stone-100 text-slate-700 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700";
  };

  return (
    <div className="space-y-5">
      {/* 3-tab navigation bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/90 bg-white p-2 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab("copilot")}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              activeTab === "copilot"
                ? "bg-[#1f6b53] text-white dark:bg-emerald-600"
                : "text-slate-600 hover:bg-stone-100 dark:text-slate-300 dark:hover:bg-slate-800"
            }`}
          >
            <Bot className="h-4 w-4" />
            <span>ИИ-аналитик (Zero-Hallucination)</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("seo")}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              activeTab === "seo"
                ? "bg-[#1f6b53] text-white dark:bg-emerald-600"
                : "text-slate-600 hover:bg-stone-100 dark:text-slate-300 dark:hover:bg-slate-800"
            }`}
          >
            <Sparkles className="h-4 w-4" />
            <span>SEO-генератор карточек</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("reviews")}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              activeTab === "reviews"
                ? "bg-[#1f6b53] text-white dark:bg-emerald-600"
                : "text-slate-600 hover:bg-stone-100 dark:text-slate-300 dark:hover:bg-slate-800"
            }`}
          >
            <MessageSquareText className="h-4 w-4" />
            <span>Отзывы и автоответы</span>
            {reviewCounts.unreplied > 0 ? (
              <span
                className={`tabular-nums rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                  activeTab === "reviews"
                    ? "bg-white/20 text-white"
                    : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                }`}
              >
                {reviewCounts.unreplied}
              </span>
            ) : null}
          </button>
        </div>
      </div>

      {/* ================= TAB 1: AI COPILOT ================= */}
      {activeTab === "copilot" ? (
        <div className="rounded-xl border border-slate-200/90 bg-white dark:border-slate-800 dark:bg-slate-900">
          {/* Header + Period */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 px-5 py-4 dark:border-slate-800">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                ИИ-аналитик с пост-верификацией цифр по БД
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Каждое число в ответе сверяется с реальными SQL-агрегатами по вашим продажам, остаткам и конкурентам
              </p>
            </div>
            <div className="inline-flex rounded-lg bg-stone-100 p-0.5 dark:bg-slate-800">
              {[7, 30, 60].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDays(d)}
                  className={`tabular-nums rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                    days === d
                      ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-white"
                      : "text-slate-500 hover:text-slate-900 dark:text-slate-400"
                  }`}
                >
                  {d} дн.
                </button>
              ))}
            </div>
          </div>

          {/* Quick Prompt Chips */}
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-stone-50/60 px-5 py-3 dark:border-slate-800 dark:bg-slate-950/50">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Быстрые вопросы:
            </span>
            {QUICK_PROMPTS.map((chip) => (
              <button
                key={chip}
                type="button"
                disabled={asking}
                onClick={() => void handleAsk(chip)}
                className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 transition hover:border-[#1f6b53] hover:text-[#1f6b53] disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-emerald-500 dark:hover:text-emerald-400"
              >
                {chip}
              </button>
            ))}
          </div>

          {/* Chat Feed */}
          <div className="max-h-[540px] space-y-5 overflow-y-auto p-5">
            {copilotLoading ? (
              <div className="py-12 text-center text-xs text-slate-400">
                Загрузка истории диалогов...
              </div>
            ) : sessions.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-stone-50/50 px-6 py-10 text-center dark:border-slate-800 dark:bg-slate-950/40">
                <Bot className="mx-auto h-8 w-8 text-[#1f6b53] dark:text-emerald-400" />
                <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-white">
                  Задайте вопрос по вашему кабинету WB / Ozon
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Нажмите на один из быстрых промптов выше или введите свой запрос в поле ниже
                </p>
              </div>
            ) : (
              sessions.map((sess) => {
                const isOpen = Boolean(expandedCitations[sess.id]);
                const citations = sess.citations ?? [];
                return (
                  <div key={sess.id} className="space-y-3">
                    {/* User question bubble */}
                    <div className="flex justify-end">
                      <div className="max-w-2xl rounded-2xl rounded-tr-sm bg-[#1f6b53] px-4 py-2.5 text-xs leading-relaxed text-white dark:bg-emerald-700">
                        <div className="font-medium">{sess.question}</div>
                        <div className="mt-1 text-right text-[10px] text-emerald-100/80">
                          {formatDateTime(sess.created_at)}
                        </div>
                      </div>
                    </div>

                    {/* Assistant answer card */}
                    <div className="max-w-3xl rounded-2xl rounded-tl-sm border border-slate-200/90 bg-stone-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/70">
                      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="flex h-6 w-6 items-center justify-center rounded-md bg-emerald-100 text-[#1f6b53] dark:bg-emerald-950 dark:text-emerald-400">
                            <Bot className="h-3.5 w-3.5" />
                          </span>
                          <span className="text-xs font-semibold text-slate-900 dark:text-white">
                            OmniMarket Copilot
                          </span>
                        </div>

                        {sess.verified ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-[#1f6b53] ring-1 ring-emerald-200 dark:bg-emerald-950/80 dark:text-emerald-300 dark:ring-emerald-800">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            Цифры проверены БД (Verified)
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200 dark:bg-amber-950/80 dark:text-amber-300 dark:ring-amber-800">
                            <ShieldAlert className="h-3.5 w-3.5" />
                            Требует ручной сверки
                          </span>
                        )}
                      </div>

                      <div className="whitespace-pre-line text-xs leading-relaxed text-slate-800 dark:text-slate-200">
                        {sess.answer}
                      </div>

                      {/* Expandable SQL citations panel */}
                      {citations.length > 0 ? (
                        <div className="mt-3 border-t border-slate-200/80 pt-2.5 dark:border-slate-800">
                          <button
                            type="button"
                            onClick={() => toggleCitations(sess.id)}
                            className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#1f6b53] hover:underline dark:text-emerald-400"
                          >
                            <Database className="h-3.5 w-3.5" />
                            <span>SQL-метрики и цитаты БД ({citations.length})</span>
                            {isOpen ? (
                              <ChevronUp className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" />
                            )}
                          </button>

                          {isOpen ? (
                            <div className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                              {citations.map((cit, idx) => (
                                <div
                                  key={`${sess.id}-cit-${idx}`}
                                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 text-[11px] dark:border-slate-800 dark:bg-slate-900"
                                >
                                  <div className="min-w-0 truncate">
                                    <span className="font-medium text-slate-700 dark:text-slate-300">
                                      {cit.label ?? cit.metric}
                                    </span>
                                    {cit.sku ? (
                                      <span className="ml-1.5 rounded bg-stone-100 px-1 py-0.5 font-mono text-[10px] text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                                        {cit.sku}
                                      </span>
                                    ) : null}
                                  </div>
                                  <span className="shrink-0 font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                                    {String(cit.value)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  </div>
                );
              })
            )}

            {asking ? (
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
                <span>Запрашиваю SQL-агрегаты и проверяю цифры ответа...</span>
              </div>
            ) : null}
          </div>

          {copilotError ? (
            <div className="mx-5 mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-300">
              {copilotError}
            </div>
          ) : null}

          {/* Input Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleAsk();
            }}
            className="flex items-center gap-2 border-t border-slate-200/80 p-4 dark:border-slate-800"
          >
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Спросите про маржу, убыточные SKU, остатки или цены конкурентов..."
              className="flex-1 rounded-lg border border-slate-200 bg-stone-50/70 px-3.5 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1f6b53] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            <button
              type="submit"
              disabled={asking || question.trim().length < 2}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1f6b53] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#17523f] disabled:opacity-50 dark:bg-emerald-600 dark:hover:bg-emerald-500"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Спросить</span>
            </button>
          </form>
        </div>
      ) : null}

      {/* ================= TAB 2: SEO GENERATOR ================= */}
      {activeTab === "seo" ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Input form */}
          <div className="rounded-xl border border-slate-200/90 bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Параметры карточки WB / Ozon
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Выберите товар из каталога или заполните характеристики вручную
            </p>

            <form onSubmit={handleGenerateSeo} className="mt-4 space-y-3.5">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Выбрать существующий SKU (опционально)
                </label>
                <select
                  value={seoProductId}
                  onChange={(e) => handleSelectSeoSku(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-stone-50/70 px-3 py-2 text-xs text-slate-900 focus:border-[#1f6b53] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                >
                  <option value="">- Ввести товар вручную -</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.sku} - {p.title} ({p.marketplace.toUpperCase()})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Название товара
                </label>
                <input
                  type="text"
                  value={seoTitle}
                  onChange={(e) => setSeoTitle(e.target.value)}
                  placeholder="Напр. Худи оверсайз с начесом, плотный футер"
                  className="w-full rounded-lg border border-slate-200 bg-stone-50/70 px-3 py-2 text-xs text-slate-900 focus:border-[#1f6b53] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Категория
                  </label>
                  <input
                    type="text"
                    value={seoCategory}
                    onChange={(e) => setSeoCategory(e.target.value)}
                    placeholder="Одежда / Красота / Электроника"
                    className="w-full rounded-lg border border-slate-200 bg-stone-50/70 px-3 py-2 text-xs text-slate-900 focus:border-[#1f6b53] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Площадка
                  </label>
                  <select
                    value={seoMarketplace}
                    onChange={(e) => setSeoMarketplace(e.target.value as Marketplace)}
                    className="w-full rounded-lg border border-slate-200 bg-stone-50/70 px-3 py-2 text-xs text-slate-900 focus:border-[#1f6b53] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  >
                    <option value="wb">Wildberries</option>
                    <option value="ozon">Ozon</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Ключевые особенности (через запятую или с новой строки)
                </label>
                <textarea
                  rows={3}
                  value={seoFeatures}
                  onChange={(e) => setSeoFeatures(e.target.value)}
                  placeholder="100% хлопок, не скатывается после стирки, двойной капюшон..."
                  className="w-full rounded-lg border border-slate-200 bg-stone-50/70 px-3 py-2 text-xs text-slate-900 focus:border-[#1f6b53] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Целевая аудитория (опционально)
                </label>
                <input
                  type="text"
                  value={seoAudience}
                  onChange={(e) => setSeoAudience(e.target.value)}
                  placeholder="Напр. женщины и мужчины 20-40 лет, повседневный стиль"
                  className="w-full rounded-lg border border-slate-200 bg-stone-50/70 px-3 py-2 text-xs text-slate-900 focus:border-[#1f6b53] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <button
                type="submit"
                disabled={seoLoading}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#1f6b53] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#17523f] disabled:opacity-60 dark:bg-emerald-600 dark:hover:bg-emerald-500"
              >
                <Sparkles className="h-4 w-4" />
                <span>{seoLoading ? "Генерируем SEO..." : "Сгенерировать SEO-карточку"}</span>
              </button>
            </form>
          </div>

          {/* Generated SEO output */}
          <div className="rounded-xl border border-slate-200/90 bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
            {!seoResult ? (
              <div className="flex h-full min-h-[320px] flex-col items-center justify-center text-center text-slate-400">
                <Sparkles className="h-8 w-8 text-slate-300 dark:text-slate-600" />
                <p className="mt-2 text-sm font-medium text-slate-600 dark:text-slate-300">
                  Результат SEO-генерации появится здесь
                </p>
                <p className="mt-1 max-w-sm text-xs">
                  Заголовок с учетом лимита символов площадки, продающее описание, буллиты и
                  высокочастотные ключевые слова
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Готовая SEO-карточка
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Площадка: {(seoResult.marketplace ?? seoMarketplace).toUpperCase()}
                      {seoResult.title_length
                        ? ` - Заголовок ${seoResult.title_length} / ${seoResult.max_title_length ?? 60} симв.`
                        : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void copyText(
                        "all",
                        [
                          seoResult.seo_title ?? seoResult.title,
                          "",
                          seoResult.description,
                          "",
                          "Преимущества:",
                          ...seoResult.bullets.map((b) => `- ${b}`),
                          "",
                          `Ключевые слова: ${seoResult.keywords.join(", ")}`,
                        ].join("\n")
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-stone-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    {copiedKey === "all" ? (
                      <Check className="h-3.5 w-3.5 text-[#1f6b53] dark:text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{copiedKey === "all" ? "Скопировано" : "Скопировать всё"}</span>
                  </button>
                </div>

                {/* SEO Title */}
                <div className="rounded-lg border border-slate-200/80 bg-stone-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                      SEO-заголовок
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void copyText("title", seoResult.seo_title ?? seoResult.title)
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1f6b53] hover:underline dark:text-emerald-400"
                    >
                      {copiedKey === "title" ? (
                        <Check className="h-3 w-3" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      {copiedKey === "title" ? "Скопировано" : "Копировать"}
                    </button>
                  </div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    {seoResult.seo_title ?? seoResult.title}
                  </p>
                </div>

                {/* Description */}
                <div className="rounded-lg border border-slate-200/80 bg-stone-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                      Описание карточки
                    </span>
                    <button
                      type="button"
                      onClick={() => void copyText("desc", seoResult.description)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1f6b53] hover:underline dark:text-emerald-400"
                    >
                      {copiedKey === "desc" ? (
                        <Check className="h-3 w-3" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      {copiedKey === "desc" ? "Скопировано" : "Копировать"}
                    </button>
                  </div>
                  <p className="whitespace-pre-line text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                    {seoResult.description}
                  </p>
                </div>

                {/* Bullets */}
                <div className="rounded-lg border border-slate-200/80 bg-stone-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                      Буллиты преимуществ ({seoResult.bullets.length})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void copyText(
                          "bullets",
                          seoResult.bullets.map((b) => `- ${b}`).join("\n")
                        )
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1f6b53] hover:underline dark:text-emerald-400"
                    >
                      {copiedKey === "bullets" ? (
                        <Check className="h-3 w-3" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      {copiedKey === "bullets" ? "Скопировано" : "Копировать"}
                    </button>
                  </div>
                  <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                    {seoResult.bullets.map((b, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#1f6b53] dark:bg-emerald-400" />
                        <span>{b}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Keywords */}
                <div className="rounded-lg border border-slate-200/80 bg-stone-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                      Ключевые запросы ({seoResult.keywords.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => void copyText("keywords", seoResult.keywords.join(", "))}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1f6b53] hover:underline dark:text-emerald-400"
                    >
                      {copiedKey === "keywords" ? (
                        <Check className="h-3 w-3" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      {copiedKey === "keywords" ? "Скопировано" : "Копировать список"}
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {seoResult.keywords.map((kw, idx) => (
                      <span
                        key={idx}
                        className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      >
                        {kw}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* ================= TAB 3: REVIEWS & AUTO-REPLIES ================= */}
      {activeTab === "reviews" ? (
        <div className="space-y-4">
          {/* Controls bar */}
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200/90 bg-white p-4 lg:flex-row lg:items-center lg:justify-between dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex flex-wrap rounded-lg bg-stone-100 p-0.5 dark:bg-slate-800">
                {(
                  [
                    { key: "all", label: `Все (${reviewCounts.all})` },
                    { key: "negative", label: `Негатив (${reviewCounts.negative})` },
                    { key: "positive", label: `Позитив (${reviewCounts.positive})` },
                    { key: "unreplied", label: `Без ответа (${reviewCounts.unreplied})` },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setReviewFilter(item.key)}
                    className={`tabular-nums rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                      reviewFilter === item.key
                        ? "bg-[#1f6b53] text-white dark:bg-emerald-600"
                        : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleBatchReplyAll()}
                disabled={batchReplying || reviewCounts.unreplied === 0}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1f6b53] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#17523f] disabled:opacity-50 dark:bg-emerald-600 dark:hover:bg-emerald-500"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>
                  {batchReplying
                    ? "Генерируем ответы..."
                    : "Сгенерировать ответы на все неотвеченные"}
                </span>
              </button>

              <button
                type="button"
                onClick={handleExportCsv}
                disabled={filteredReviews.length === 0}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-stone-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Скачать CSV</span>
              </button>
            </div>
          </div>

          {/* Tag quick filters */}
          <div className="flex flex-wrap items-center gap-1.5 px-1">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Теги проблем:
            </span>
            <button
              type="button"
              onClick={() => setTagFilter("")}
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
                tagFilter === ""
                  ? "bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900"
                  : "bg-stone-100 text-slate-600 hover:bg-stone-200 dark:bg-slate-800 dark:text-slate-300"
              }`}
            >
              Все теги
            </button>
            {HIGHLIGHT_TAGS.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => setTagFilter((prev) => (prev === tag ? "" : tag))}
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
                  tagFilter === tag
                    ? "bg-[#1f6b53] text-white dark:bg-emerald-600"
                    : "bg-stone-100 text-slate-600 hover:bg-stone-200 dark:bg-slate-800 dark:text-slate-300"
                }`}
              >
                #{tag}
              </button>
            ))}
          </div>

          {/* Reviews list */}
          {reviewsLoading ? (
            <div className="rounded-xl border border-slate-200 bg-white py-12 text-center text-xs text-slate-400 dark:border-slate-800 dark:bg-slate-900">
              Загрузка отзывов...
            </div>
          ) : filteredReviews.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white py-12 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
              <FileSpreadsheet className="mb-2 h-6 w-6 text-slate-400" />
              Нет отзывов, подходящих под выбранный фильтр
            </div>
          ) : (
            <div className="space-y-3">
              {filteredReviews.map((rev) => {
                const sb = sentimentBadge(rev.sentiment);
                return (
                  <div
                    key={rev.id}
                    className="rounded-xl border border-slate-200/90 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-slate-900 dark:text-white">
                            {rev.author_name}
                          </span>
                          <div className="flex items-center gap-0.5 text-amber-500">
                            {Array.from({ length: 5 }).map((_, idx) => (
                              <Star
                                key={idx}
                                className={`h-3 w-3 ${
                                  idx < rev.rating
                                    ? "fill-amber-400 text-amber-400"
                                    : "text-slate-300 dark:text-slate-700"
                                }`}
                              />
                            ))}
                          </div>
                          <span
                            className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${sb.cls}`}
                          >
                            {sb.label}
                          </span>
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                              rev.marketplace === "wb"
                                ? "bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300"
                                : "bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300"
                            }`}
                          >
                            {rev.marketplace === "wb" ? "WB" : "Ozon"}
                          </span>
                        </div>

                        {rev.product_title || rev.sku ? (
                          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                            {rev.sku ? (
                              <span className="mr-1.5 font-mono text-slate-400">{rev.sku}</span>
                            ) : null}
                            <span>{rev.product_title}</span>
                          </div>
                        ) : null}
                      </div>

                      <span className="tabular-nums text-[11px] text-slate-400">
                        {formatDateTime(rev.created_at)}
                      </span>
                    </div>

                    <p className="mt-2.5 text-xs leading-relaxed text-slate-800 dark:text-slate-200">
                      {rev.text}
                    </p>

                    {/* Tags */}
                    {rev.tags && rev.tags.length > 0 ? (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {rev.tags.map((tag) => (
                          <span
                            key={tag}
                            className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${tagClass(tag)}`}
                          >
                            #{tag}
                          </span>
                        ))}
                      </div>
                    ) : null}

                    {/* Reply block or single-reply action */}
                    {rev.reply_text ? (
                      <div className="mt-3 rounded-lg border border-emerald-200/80 bg-emerald-50/50 p-3 dark:border-emerald-900/60 dark:bg-emerald-950/30">
                        <div className="mb-1 flex items-center justify-between text-[11px]">
                          <span className="font-semibold text-[#1f6b53] dark:text-emerald-400">
                            Ответ магазина
                          </span>
                          <span className="tabular-nums text-slate-400">
                            {formatDateTime(rev.replied_at)}
                          </span>
                        </div>
                        <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                          {rev.reply_text}
                        </p>
                      </div>
                    ) : (
                      <div className="mt-3 flex items-center justify-between rounded-lg border border-dashed border-slate-200 bg-stone-50/60 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/40">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          Отзыв без ответа
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleReplySingle(rev.id)}
                          disabled={replyingId === rev.id || batchReplying}
                          className="inline-flex items-center gap-1 rounded-md bg-[#1f6b53] px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-[#17523f] disabled:opacity-50 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                        >
                          <Sparkles className="h-3 w-3" />
                          <span>
                            {replyingId === rev.id ? "Генерация..." : "Сгенерировать ответ"}
                          </span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
