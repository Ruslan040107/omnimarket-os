import type {
  AiCopilotAskRequest,
  AiCopilotResponse,
  AiSessionItem,
  AlertItem,
  AnalyticsOverviewResponse,
  ApiKeyCreated,
  ApiKeyItem,
  AuthMeResponse,
  AuthResponse,
  BatchReplyResponse,
  BillingInvoice,
  BillingPlan,
  CompetitorCheckResponse,
  CompetitorHistoryResponse,
  CompetitorSnapshot,
  CompetitorWatch,
  CreateCompetitorPayload,
  CreateProductPayload,
  CreateReviewPayload,
  CreateStorePayload,
  InviteMemberPayload,
  InvoiceConfirmResponse,
  Marketplace,
  PlanCode,
  PriceListImportResponse,
  ProductItem,
  ReviewItem,
  ReviewSentiment,
  SeoGenerateRequest,
  SeoGenerateResponse,
  StoreItem,
  StoreSyncResponse,
  UnitEconCalcRequest,
  UnitEconCalcResponse,
  UpdateProductPayload,
  WorkspaceMember,
  WorkspaceRole,
} from "./types";

const TOKEN_STORAGE_KEY = "omnimarket_access_token";

export class ApiError extends Error {
  status: number;
  detail: unknown;

  constructor(message: string, status: number, detail?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors in restricted environments
  }
}

function buildQuery(params: Record<string, string | number | boolean | null | undefined>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") {
      qs.set(k, String(v));
    }
  }
  const s = qs.toString();
  return s ? `?${s}` : "";
}

async function request<T>(
  path: string,
  options: RequestInit & { skipAuth?: boolean } = {}
): Promise<T> {
  const { skipAuth, headers: customHeaders, body, ...rest } = options;
  const headers = new Headers(customHeaders ?? {});

  if (!skipAuth) {
    const token = getStoredToken();
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
  }

  if (body && !(body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(path, {
    ...rest,
    headers,
    body,
  });

  if (res.status === 204) {
    return undefined as T;
  }

  const contentType = res.headers.get("content-type") ?? "";
  let payload: unknown = null;
  if (contentType.includes("application/json")) {
    payload = await res.json().catch(() => null);
  } else {
    const text = await res.text().catch(() => "");
    payload = text ? { detail: text } : null;
  }

  if (!res.ok) {
    const detail =
      payload && typeof payload === "object" && "detail" in payload
        ? (payload as { detail: unknown }).detail
        : payload;
    const message =
      typeof detail === "string"
        ? detail
        : Array.isArray(detail) && detail[0]?.msg
          ? String(detail[0].msg)
          : `Ошибка запроса (${res.status})`;
    throw new ApiError(message, res.status, detail);
  }

  return payload as T;
}

export const api = {
  // --- Auth ---
  login(email: string, password: string): Promise<AuthResponse> {
    return request<AuthResponse>("/api/v1/auth/login", {
      method: "POST",
      skipAuth: true,
      body: JSON.stringify({ email, password }),
    });
  },

  register(payload: {
    email: string;
    password: string;
    full_name: string;
    workspace_name?: string;
  }): Promise<AuthResponse> {
    return request<AuthResponse>("/api/v1/auth/register", {
      method: "POST",
      skipAuth: true,
      body: JSON.stringify(payload),
    });
  },

  demoLogin(): Promise<AuthResponse> {
    return request<AuthResponse>("/api/v1/auth/demo", {
      method: "POST",
      skipAuth: true,
    });
  },

  me(): Promise<AuthMeResponse> {
    return request<AuthMeResponse>("/api/v1/auth/me");
  },

  // --- Analytics Overview ---
  getOverview(params?: {
    days?: number;
    store_id?: number | null;
  }): Promise<AnalyticsOverviewResponse> {
    const q = buildQuery({
      days: params?.days ?? 30,
      store_id: params?.store_id ?? undefined,
    });
    return request<AnalyticsOverviewResponse>(`/api/v1/analytics/overview${q}`);
  },

  // --- Products, Unit Economics & Price Lists ---
  getProducts(params?: {
    store_id?: number | null;
    search?: string;
    marketplace?: Marketplace | "";
  }): Promise<ProductItem[]> {
    const q = buildQuery({
      store_id: params?.store_id ?? undefined,
      search: params?.search,
      marketplace: params?.marketplace,
    });
    return request<ProductItem[]>(`/api/v1/products${q}`);
  },

  createProduct(payload: CreateProductPayload): Promise<ProductItem> {
    return request<ProductItem>("/api/v1/products", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  updateProduct(productId: number, payload: UpdateProductPayload): Promise<ProductItem> {
    return request<ProductItem>(`/api/v1/products/${productId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  calcUnitEconomics(payload: UnitEconCalcRequest): Promise<UnitEconCalcResponse> {
    return request<UnitEconCalcResponse>("/api/v1/products/unit-economics/calc", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  importPriceList(csvText: string): Promise<PriceListImportResponse> {
    return request<PriceListImportResponse>("/api/v1/products/import-pricelist", {
      method: "POST",
      body: JSON.stringify({ csv_text: csvText }),
    });
  },

  importPriceListFile(file: File): Promise<PriceListImportResponse> {
    const form = new FormData();
    form.append("file", file);
    return request<PriceListImportResponse>("/api/v1/products/import-pricelist", {
      method: "POST",
      body: form,
    });
  },

  // --- Competitors ---
  getCompetitors(): Promise<CompetitorWatch[]> {
    return request<CompetitorWatch[]>("/api/v1/competitors");
  },

  createCompetitor(payload: CreateCompetitorPayload): Promise<CompetitorWatch> {
    return request<CompetitorWatch>("/api/v1/competitors", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  deleteCompetitor(watchId: number): Promise<void> {
    return request<void>(`/api/v1/competitors/${watchId}`, {
      method: "DELETE",
    });
  },

  checkCompetitor(watchId: number): Promise<CompetitorCheckResponse> {
    return request<CompetitorCheckResponse>(`/api/v1/competitors/${watchId}/check`, {
      method: "POST",
    });
  },

  async getCompetitorHistory(watchId: number): Promise<CompetitorSnapshot[]> {
    const res = await request<CompetitorHistoryResponse | CompetitorSnapshot[]>(
      `/api/v1/competitors/${watchId}/history`
    );
    return Array.isArray(res) ? res : (res.snapshots ?? []);
  },

  // --- AI Copilot, SEO & Reviews ---
  askCopilot(payload: AiCopilotAskRequest): Promise<AiCopilotResponse> {
    return request<AiCopilotResponse>("/api/v1/ai/copilot/ask", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  getCopilotHistory(): Promise<AiSessionItem[]> {
    return request<AiSessionItem[]>("/api/v1/ai/copilot/history");
  },

  generateSeo(payload: SeoGenerateRequest): Promise<SeoGenerateResponse> {
    return request<SeoGenerateResponse>("/api/v1/ai/seo/generate", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  getReviews(params?: {
    sentiment?: ReviewSentiment | "";
    unreplied_only?: boolean;
  }): Promise<ReviewItem[]> {
    const q = buildQuery({
      sentiment: params?.sentiment,
      unreplied_only: params?.unreplied_only ? true : undefined,
    });
    return request<ReviewItem[]>(`/api/v1/ai/reviews${q}`);
  },

  createReview(payload: CreateReviewPayload): Promise<ReviewItem> {
    return request<ReviewItem>("/api/v1/ai/reviews", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  batchReplyReviews(reviewIds?: number[]): Promise<BatchReplyResponse> {
    return request<BatchReplyResponse>("/api/v1/ai/reviews/batch-reply", {
      method: "POST",
      body: JSON.stringify(reviewIds ? { review_ids: reviewIds } : {}),
    });
  },

  // --- Stores ---
  getStores(): Promise<StoreItem[]> {
    return request<StoreItem[]>("/api/v1/stores");
  },

  createStore(payload: CreateStorePayload): Promise<StoreItem> {
    return request<StoreItem>("/api/v1/stores", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  deleteStore(storeId: number): Promise<void> {
    return request<void>(`/api/v1/stores/${storeId}`, {
      method: "DELETE",
    });
  },

  syncStore(storeId: number): Promise<StoreSyncResponse> {
    return request<StoreSyncResponse>(`/api/v1/stores/${storeId}/sync`, {
      method: "POST",
    });
  },

  // --- Workspace Members ---
  getMembers(): Promise<WorkspaceMember[]> {
    return request<WorkspaceMember[]>("/api/v1/workspaces/members");
  },

  inviteMember(payload: InviteMemberPayload): Promise<WorkspaceMember> {
    return request<WorkspaceMember>("/api/v1/workspaces/members", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  updateMemberRole(memberId: number, role: WorkspaceRole): Promise<WorkspaceMember> {
    return request<WorkspaceMember>(`/api/v1/workspaces/members/${memberId}`, {
      method: "PATCH",
      body: JSON.stringify({ role }),
    });
  },

  // --- Billing ---
  getBillingPlans(): Promise<BillingPlan[]> {
    return request<BillingPlan[]>("/api/v1/billing/plans");
  },

  getBillingInvoices(): Promise<BillingInvoice[]> {
    return request<BillingInvoice[]>("/api/v1/billing/invoices");
  },

  createBillingInvoice(plan: PlanCode): Promise<BillingInvoice> {
    return request<BillingInvoice>("/api/v1/billing/invoices", {
      method: "POST",
      body: JSON.stringify({ plan }),
    });
  },

  confirmBillingInvoice(invoiceId: number): Promise<InvoiceConfirmResponse> {
    return request<InvoiceConfirmResponse>(`/api/v1/billing/invoices/${invoiceId}/confirm`, {
      method: "POST",
    });
  },

  // --- API Keys ---
  getApiKeys(): Promise<ApiKeyItem[]> {
    return request<ApiKeyItem[]>("/api/v1/api-keys");
  },

  createApiKey(name: string): Promise<ApiKeyCreated> {
    return request<ApiKeyCreated>("/api/v1/api-keys", {
      method: "POST",
      body: JSON.stringify({ name }),
    });
  },

  deleteApiKey(keyId: number): Promise<void> {
    return request<void>(`/api/v1/api-keys/${keyId}`, {
      method: "DELETE",
    });
  },

  // --- Alerts ---
  getAlerts(): Promise<AlertItem[]> {
    return request<AlertItem[]>("/api/v1/alerts");
  },

  markAlertRead(alertId: number): Promise<AlertItem> {
    return request<AlertItem>(`/api/v1/alerts/${alertId}/read`, {
      method: "POST",
    });
  },

  markAllAlertsRead(): Promise<{ updated_count: number }> {
    return request<{ updated_count: number }>("/api/v1/alerts/read-all", {
      method: "POST",
    });
  },
};
