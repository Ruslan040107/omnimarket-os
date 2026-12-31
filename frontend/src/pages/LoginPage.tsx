import React, { useState } from "react";
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Lock,
  Mail,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
  User as UserIcon,
  Building2,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import { ApiError } from "../lib/api";

export default function LoginPage() {
  const { login, register, loginDemo } = useAuth();
  const { theme, toggleTheme } = useTheme();

  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("demo@omnimarket.ru");
  const [password, setPassword] = useState("demo12345");
  const [fullName, setFullName] = useState("");
  const [workspaceName, setWorkspaceName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === "login") {
        await login(email.trim(), password);
      } else {
        await register({
          email: email.trim(),
          password,
          full_name: fullName.trim() || "Селлер",
          workspace_name: workspaceName.trim() || undefined,
        });
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Не удалось выполнить вход");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemo = async () => {
    setError(null);
    setDemoLoading(true);
    try {
      await loginDemo();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Не удалось открыть демо-кабинет");
    } finally {
      setDemoLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col bg-stone-50 text-slate-900 lg:flex-row dark:bg-slate-950 dark:text-slate-100">
      {/* Theme switcher */}
      <button
        type="button"
        onClick={toggleTheme}
        className="fixed top-4 right-4 z-20 flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-xs transition hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
        aria-label="Переключить тему"
      >
        {theme === "dark" ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
      </button>

      {/* Left value proposition column */}
      <div className="flex flex-col justify-between border-b border-slate-200/80 bg-white px-6 py-10 lg:w-[46%] lg:border-r lg:border-b-0 lg:px-12 lg:py-14 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#1f6b53] text-sm font-bold text-white shadow-xs">
              OM
            </div>
            <div>
              <div className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
                OmniMarket OS
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Финансовая ОС для селлеров Wildberries и Ozon
              </div>
            </div>
          </div>

          <h1 className="mt-10 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl dark:text-white">
            Реальная чистая прибыль, юнит-экономика и радар конкурентов в одном окне
          </h1>
          <p className="mt-4 max-w-lg text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            Считайте P&amp;L по каждому SKU с учетом процента выкупа, обратной логистики,
            хранения, ДРР и налогов (УСН 6% / НПД 4% / УСН 15%). Никаких ручных таблиц.
          </p>

          <div className="mt-8 space-y-3.5">
            {[
              {
                icon: BarChart3,
                title: "P&L и ABC-анализ в реальном времени",
                desc: "Авторасчет дней остатка, точки дозаказа и убыточных карточек по WB и Ozon.",
              },
              {
                icon: ShieldCheck,
                title: "ИИ-аналитик с верификацией цифр по БД",
                desc: "Каждый ответ проходит проверку против SQL-метрик. Ноль галлюцинаций.",
              },
              {
                icon: Sparkles,
                title: "Мониторинг конкурентов и автоответы на отзывы",
                desc: "Мгновенные алерты при демпинге и пакетная обработка негатива.",
              },
            ].map((feat) => {
              const Icon = feat.icon;
              return (
                <div
                  key={feat.title}
                  className="flex items-start gap-3 rounded-xl border border-slate-200/80 bg-stone-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-[#1f6b53] dark:bg-emerald-950/70 dark:text-emerald-400">
                    <Icon className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {feat.title}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {feat.desc}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="mt-10 flex flex-wrap items-center gap-4 border-t border-slate-200/80 pt-6 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 text-[#1f6b53] dark:text-emerald-400" />
            Шифрование API-токенов (Fernet)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 text-[#1f6b53] dark:text-emerald-400" />
            Python SDK &amp; WebSocket алерты
          </span>
        </div>
      </div>

      {/* Right auth card column */}
      <div className="flex flex-1 items-center justify-center px-6 py-10 lg:px-12">
        <div className="w-full max-w-md">
          {/* 1-click demo banner */}
          <div className="mb-6 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5 dark:border-emerald-900/70 dark:bg-emerald-950/30">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold tracking-wide text-[#1f6b53] uppercase dark:text-emerald-400">
                Быстрый старт за 1 клик
              </span>
              <span className="rounded-md bg-white/80 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-900 dark:text-slate-300">
                12 SKU - 60 дней
              </span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
              Откройте предзаполненный кабинет с данными WB и Ozon, конкурентами, отзывами и
              проблемными остатками.
            </p>
            <button
              type="button"
              onClick={handleDemo}
              disabled={demoLoading}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-[#1f6b53] px-4 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-[#17523f] disabled:opacity-60 dark:bg-emerald-600 dark:hover:bg-emerald-500"
            >
              <span>
                {demoLoading
                  ? "Подготовка демо-кабинета..."
                  : "Войти в демо-кабинет (WB + Ozon, 60 дней)"}
              </span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          {/* Standard Login / Register card */}
          <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-5 grid grid-cols-2 rounded-lg bg-stone-100 p-1 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => {
                  setMode("login");
                  setError(null);
                }}
                className={`rounded-md py-1.5 text-xs font-semibold transition ${
                  mode === "login"
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white"
                    : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                Вход в аккаунт
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("register");
                  setError(null);
                }}
                className={`rounded-md py-1.5 text-xs font-semibold transition ${
                  mode === "register"
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white"
                    : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                Регистрация
              </button>
            </div>

            {error ? (
              <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-300">
                {error}
              </div>
            ) : null}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === "register" ? (
                <>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Имя и фамилия
                    </label>
                    <div className="relative">
                      <UserIcon className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Алексей Соколов"
                        className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 outline-none focus:border-[#1f6b53] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Название компании / кабинета
                    </label>
                    <div className="relative">
                      <Building2 className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                      <input
                        type="text"
                        value={workspaceName}
                        onChange={(e) => setWorkspaceName(e.target.value)}
                        placeholder="ИП Соколов - WB & Ozon"
                        className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 outline-none focus:border-[#1f6b53] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </div>
                  </div>
                </>
              ) : null}

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Email
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="seller@company.ru"
                    className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 outline-none focus:border-[#1f6b53] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Пароль
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Минимум 6 символов"
                    className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 outline-none focus:border-[#1f6b53] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
              >
                {submitting
                  ? "Выполняем запрос..."
                  : mode === "login"
                    ? "Войти"
                    : "Создать рабочее пространство"}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
