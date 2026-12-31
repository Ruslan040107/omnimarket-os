import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  KeyRound,
  Plus,
  RefreshCw,
  Shield,
  Store,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { api, ApiError } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import type { Marketplace, StoreItem, WorkspaceMember, WorkspaceRole } from "../lib/types";
import { formatDateTime, marketplaceLabel, roleLabel } from "../lib/format";

export default function StoresTeamPage() {
  const { role: currentRole, pushToast } = useAuth();
  const [stores, setStores] = useState<StoreItem[]>([]);
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncingId, setSyncingId] = useState<number | null>(null);

  // Add store form
  const [marketplace, setMarketplace] = useState<Marketplace>("wb");
  const [storeName, setStoreName] = useState("");
  const [apiToken, setApiToken] = useState("");
  const [creatingStore, setCreatingStore] = useState(false);

  // Invite member form
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [inviteRole, setInviteRole] = useState<WorkspaceRole>("analyst");
  const [inviting, setInviting] = useState(false);

  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [storesList, membersList] = await Promise.all([
        api.getStores(),
        api.getMembers(),
      ]);
      setStores(storesList);
      setMembers(membersList);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Не удалось загрузить данные");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleAddStore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!storeName.trim() || !apiToken.trim()) return;
    setCreatingStore(true);
    setError(null);
    try {
      const created = await api.createStore({
        marketplace,
        name: storeName.trim(),
        api_token: apiToken.trim(),
      });
      setStores((prev) => [created, ...prev]);
      setStoreName("");
      setApiToken("");
      pushToast({
        severity: "success",
        title: "Кабинет подключен",
        message: `${marketplaceLabel(created.marketplace)} - ${created.name} добавлен. Токен зашифрован.`,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Не удалось добавить кабинет");
    } finally {
      setCreatingStore(false);
    }
  };

  const handleSync = async (store: StoreItem) => {
    setSyncingId(store.id);
    setError(null);
    try {
      const res = await api.syncStore(store.id);
      const updatedTime = res.synced_at ?? new Date().toISOString();
      setStores((prev) =>
        prev.map((s) =>
          s.id === store.id ? { ...s, last_synced_at: updatedTime, status: res.status || "active" } : s
        )
      );
      pushToast({
        severity: "success",
        title: "Синхронизация завершена",
        message: res.message ?? `Кабинет "${store.name}" успешно обновлен.`,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Ошибка синхронизации");
    } finally {
      setSyncingId(null);
    }
  };

  const handleDeleteStore = async (store: StoreItem) => {
    if (!window.confirm(`Удалить кабинет "${store.name}"?`)) return;
    try {
      await api.deleteStore(store.id);
      setStores((prev) => prev.filter((s) => s.id !== store.id));
      pushToast({
        severity: "info",
        title: "Кабинет удален",
        message: `Кабинет "${store.name}" отключен от рабочего пространства.`,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Не удалось удалить кабинет");
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    setInviting(true);
    setError(null);
    try {
      const member = await api.inviteMember({
        email: inviteEmail.trim(),
        full_name: inviteName.trim() || undefined,
        role: inviteRole,
      });
      setMembers((prev) => [...prev, member]);
      setInviteEmail("");
      setInviteName("");
      pushToast({
        severity: "success",
        title: "Участник добавлен",
        message: `${member.email} получил роль "${roleLabel(member.role)}".`,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Не удалось пригласить участника");
    } finally {
      setInviting(false);
    }
  };

  const handleRoleChange = async (memberId: number, newRole: WorkspaceRole) => {
    try {
      const updated = await api.updateMemberRole(memberId, newRole);
      setMembers((prev) => prev.map((m) => (m.id === memberId ? updated : m)));
      pushToast({
        severity: "success",
        title: "Роль обновлена",
        message: `Новая роль для ${updated.email}: ${roleLabel(updated.role)}.`,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Не удалось изменить роль");
    }
  };

  const canManage = currentRole === "owner" || currentRole === "manager";

  return (
    <div className="space-y-6">
      {error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      ) : null}

      {/* Stores Section */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Connected stores list */}
        <div className="rounded-xl border border-slate-200/90 bg-white p-5 lg:col-span-2 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Store className="h-4 w-4 text-[#1f6b53] dark:text-emerald-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Подключенные кабинеты маркетплейсов
              </h2>
            </div>
            <span className="tabular-nums rounded-md bg-stone-100 px-2 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {stores.length} шт.
            </span>
          </div>

          {loading ? (
            <div className="py-10 text-center text-xs text-slate-400">Загрузка кабинетов...</div>
          ) : stores.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
              Подключите первый кабинет Wildberries или Ozon справа
            </div>
          ) : (
            <div className="space-y-3">
              {stores.map((store) => (
                <div
                  key={store.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200/80 bg-stone-50/50 p-4 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-950/50"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-md px-2 py-0.5 text-[11px] font-bold uppercase ${
                          store.marketplace === "wb"
                            ? "bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300"
                            : "bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300"
                        }`}
                      >
                        {store.marketplace === "wb" ? "Wildberries" : "Ozon"}
                      </span>
                      <span className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                        {store.name}
                      </span>
                      {store.is_demo ? (
                        <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#1f6b53] dark:bg-emerald-950/70 dark:text-emerald-400">
                          DEMO
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {store.status}
                      </span>
                      <span className="tabular-nums">
                        Синхронизация: {formatDateTime(store.last_synced_at)}
                      </span>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleSync(store)}
                      disabled={syncingId === store.id}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-[#1f6b53] hover:text-[#1f6b53] disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-emerald-500"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${syncingId === store.id ? "animate-spin" : ""}`}
                      />
                      <span>Синхронизировать</span>
                    </button>
                    {canManage ? (
                      <button
                        type="button"
                        onClick={() => void handleDeleteStore(store)}
                        className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-400 transition hover:border-rose-300 hover:text-rose-600 dark:border-slate-700 dark:bg-slate-800 dark:hover:border-rose-800 dark:hover:text-rose-400"
                        title="Удалить кабинет"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Add store form */}
        <div className="rounded-xl border border-slate-200/90 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center gap-2">
            <Plus className="h-4 w-4 text-[#1f6b53] dark:text-emerald-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Подключить кабинет
            </h2>
          </div>

          <form onSubmit={handleAddStore} className="space-y-3.5">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Маркетплейс
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(["wb", "ozon"] as Marketplace[]).map((mp) => (
                  <button
                    key={mp}
                    type="button"
                    onClick={() => setMarketplace(mp)}
                    className={`rounded-lg border py-2 text-xs font-semibold transition ${
                      marketplace === mp
                        ? "border-[#1f6b53] bg-emerald-50 text-[#1f6b53] dark:border-emerald-500 dark:bg-emerald-950/60 dark:text-emerald-300"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-stone-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
                    }`}
                  >
                    {mp === "wb" ? "Wildberries" : "Ozon"}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Название кабинета
              </label>
              <input
                type="text"
                required
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                placeholder="ИП Петров - Основной WB"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#1f6b53] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                API-токен (Статистика / Seller API)
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="password"
                  required
                  value={apiToken}
                  onChange={(e) => setApiToken(e.target.value)}
                  placeholder="Вставьте токен маркетплейса"
                  className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-3 pl-8 font-mono text-xs text-slate-900 outline-none focus:border-[#1f6b53] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <p className="mt-1 text-[11px] text-slate-400">
                Хранится в зашифрованном виде (Fernet AES-128) и не возвращается в API.
              </p>
            </div>

            <button
              type="submit"
              disabled={creatingStore}
              className="w-full rounded-lg bg-[#1f6b53] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#17523f] disabled:opacity-50 dark:bg-emerald-600 dark:hover:bg-emerald-500"
            >
              {creatingStore ? "Подключение..." : "Добавить кабинет"}
            </button>
          </form>
        </div>
      </div>

      {/* Team Members Section */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200/90 bg-white lg:col-span-2 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-200/80 px-5 py-4 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-[#1f6b53] dark:text-emerald-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Команда и роли доступа (RBAC)
              </h2>
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {members.length} участн.
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200/80 bg-stone-50/70 text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                  <th className="px-5 py-3">Участник</th>
                  <th className="px-5 py-3">Email</th>
                  <th className="px-5 py-3">Роль</th>
                  <th className="px-5 py-3 text-right">Добавлен</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {members.map((m) => (
                  <tr key={m.id}>
                    <td className="px-5 py-3 font-medium text-slate-900 dark:text-slate-100">
                      {m.full_name}
                    </td>
                    <td className="px-5 py-3 text-slate-600 dark:text-slate-400">{m.email}</td>
                    <td className="px-5 py-3">
                      {currentRole === "owner" ? (
                        <select
                          value={m.role}
                          onChange={(e) =>
                            void handleRoleChange(m.id, e.target.value as WorkspaceRole)
                          }
                          className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-800 outline-none focus:border-[#1f6b53] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                        >
                          <option value="owner">Владелец (owner)</option>
                          <option value="manager">Менеджер (manager)</option>
                          <option value="analyst">Аналитик (analyst)</option>
                        </select>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md bg-stone-100 px-2 py-0.5 font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          <Shield className="h-3 w-3" />
                          {roleLabel(m.role)}
                        </span>
                      )}
                    </td>
                    <td className="tabular-nums px-5 py-3 text-right text-slate-400">
                      {formatDateTime(m.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Invite form */}
        <div className="rounded-xl border border-slate-200/90 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-[#1f6b53] dark:text-emerald-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Пригласить участника
            </h2>
          </div>

          <form onSubmit={handleInvite} className="space-y-3.5">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Email сотрудника
              </label>
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="manager@company.ru"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#1f6b53] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Имя
              </label>
              <input
                type="text"
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
                placeholder="Мария Иванова"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#1f6b53] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Роль доступа
              </label>
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as WorkspaceRole)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#1f6b53] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="analyst">Аналитик - просмотр отчетов и P&amp;L</option>
                <option value="manager">Менеджер - товары, прайсы, отзывы</option>
                <option value="owner">Владелец - полный доступ и биллинг</option>
              </select>
            </div>

            <button
              type="submit"
              disabled={inviting}
              className="w-full rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
            >
              {inviting ? "Добавление..." : "Добавить в команду"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
