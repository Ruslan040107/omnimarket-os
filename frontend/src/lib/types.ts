export type Marketplace = "wb" | "ozon";
export type TaxSystem = "usn6" | "npd4" | "usn15";
export type PlanCode = "free" | "pro" | "agency";
export type WorkspaceRole = "owner" | "manager" | "analyst";
export type AbcClass = "A" | "B" | "C";
export type AlertSeverity = "info" | "warning" | "critical";
export type ReviewSentiment = "positive" | "neutral" | "negative";

export type NavTab =
  | "overview"
  | "sku"
  | "competitors"
  | "ai"
  | "pricelists"
  | "stores"
  | "billing";

// --- Auth & Workspace ---

export interface User {
  id: number;
  email: string;
  full_name: string;
  created_at?: string;
}

export interface Workspace {
  id: number;
  name: string;
  plan: PlanCode;
  tax_system: TaxSystem;
  created_at?: string;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: User;
  workspace: Workspace;
  role: WorkspaceRole;
}

export interface AuthMeResponse {
  user: User;
  workspace: Workspace;
  role: WorkspaceRole;
}

export interface WorkspaceMember {
  id: number;
  workspace_id?: number;
  user_id: number;
  email: string;
  full_name: string;
  role: WorkspaceRole;
  created_at?: string;
}

export interface InviteMemberPayload {
  email: string;
  full_name?: string;
  role: WorkspaceRole;
  password?: string;
}

// --- Stores ---

export interface StoreItem {
  id: number;
  workspace_id?: number;
  marketplace: Marketplace;
  name: string;
  is_demo: boolean;
  status: string;
  has_token?: boolean;
  last_synced_at: string | null;
  created_at?: string;
}

export interface CreateStorePayload {
  marketplace: Marketplace;
  name: string;
  api_token: string;
  is_demo?: boolean;
}

export interface StoreSyncResponse {
  store_id: number;
  status: string;
  synced_at: string;
  products_updated: number;
  metrics_refreshed: number;
  message: string;
}

// --- Billing & API Keys ---

export interface BillingPlan {
  code: PlanCode;
  name: string;
  price_rub: number;
  max_stores?: number;
  max_skus?: number;
  description?: string;
  features: string[];
}

export interface BillingInvoice {
  id: number;
  workspace_id?: number;
  plan: PlanCode;
  amount_rub: number;
  status: "pending" | "paid" | "cancelled";
  sbp_qr_payload: string;
  created_at: string;
  paid_at: string | null;
}

export interface InvoiceConfirmResponse {
  invoice: BillingInvoice;
  workspace_plan: PlanCode;
}

export interface ApiKeyItem {
  id: number;
  workspace_id?: number;
  name: string;
  key_prefix: string;
  is_active: boolean;
  last_used_at: string | null;
  created_at: string;
}

export interface ApiKeyCreated extends ApiKeyItem {
  api_key: string;
}

// --- Analytics Overview ---

export interface OverviewKpis {
  revenue_rub: number;
  net_profit_rub: number;
  margin_pct: number;
  drr_pct: number;
  orders_qty: number;
  sales_qty: number;
  returns_qty: number;
  low_stock_count: number;
  unread_alerts_count: number;
}

export interface DailySeriesPoint {
  date: string;
  revenue_rub: number;
  net_profit_rub: number;
  ad_spend_rub: number;
  orders_qty: number;
}

export interface AbcItem {
  product_id?: number;
  sku: string;
  title: string;
  marketplace: Marketplace;
  revenue_rub: number;
  net_profit_rub: number;
  margin_pct: number;
  share_pct: number;
  abc_class: AbcClass;
  stock_qty: number;
  days_of_stock_left: number;
  restock_qty: number;
}

export interface StoreBreakdownItem {
  store_id: number;
  store_name?: string;
  name?: string;
  marketplace: Marketplace;
  revenue_rub: number;
  net_profit_rub: number;
  margin_pct?: number;
  orders_qty?: number;
}

export interface AnalyticsOverviewResponse {
  days: number;
  kpis: OverviewKpis;
  series: DailySeriesPoint[];
  abc: AbcItem[];
  store_breakdown: StoreBreakdownItem[];
}

// --- Products, Unit Economics & Price Lists ---

export interface ProductItem {
  id: number;
  workspace_id?: number;
  store_id: number;
  sku: string;
  title: string;
  category: string;
  marketplace: Marketplace;
  price_rub: number;
  cost_rub: number;
  commission_pct: number;
  logistics_rub: number;
  storage_rub_day: number;
  buyout_pct: number;
  stock_qty: number;
  min_stock_days: number;
  days_of_stock_left?: number | null;
  restock_qty?: number | null;
  abc_class?: AbcClass | null;
  revenue_rub?: number | null;
  net_profit_rub?: number | null;
  margin_pct?: number | null;
  drr_pct?: number | null;
  created_at?: string;
  updated_at?: string;
}

export interface CreateProductPayload {
  store_id: number;
  sku: string;
  title: string;
  category: string;
  marketplace: Marketplace;
  price_rub: number;
  cost_rub: number;
  commission_pct?: number;
  logistics_rub?: number;
  storage_rub_day?: number;
  buyout_pct?: number;
  stock_qty?: number;
  min_stock_days?: number;
}

export type UpdateProductPayload = Partial<Omit<CreateProductPayload, "store_id" | "sku">>;

export interface UnitEconCalcRequest {
  price_rub: number;
  cost_rub: number;
  commission_pct: number;
  logistics_rub: number;
  storage_rub_day?: number;
  storage_days?: number;
  buyout_pct?: number;
  ad_drr_pct?: number;
  tax_system?: TaxSystem;
  return_logistics_rub?: number;
}

export interface UnitEconCalcResponse {
  price_rub: number;
  cost_rub: number;
  commission_rub: number;
  effective_logistics_rub: number;
  storage_rub: number;
  ad_spend_rub: number;
  tax_rub: number;
  total_costs_rub: number;
  tax_system: TaxSystem;
  profit_before_tax_rub: number;
  net_profit_rub: number;
  margin_pct: number;
  roi_pct: number;
  breakeven_price_rub: number;
  breakdown: {
    cogs_rub: number;
    commission_rub: number;
    logistics_rub: number;
    storage_rub: number;
    ad_spend_rub: number;
    tax_rub: number;
    net_profit_rub: number;
  };
}

export interface PriceListChange {
  sku: string;
  title?: string;
  old_cost: number;
  new_cost: number;
  delta_pct: number;
}

export interface PriceListImportResponse {
  updated_count: number;
  unmatched_rows: string[];
  changes: PriceListChange[];
}

// --- Competitors ---

export interface CompetitorSnapshot {
  id: number;
  watch_id: number;
  price_rub: number;
  in_stock: boolean;
  checked_at: string;
}

export interface CompetitorWatch {
  id: number;
  workspace_id?: number;
  product_id: number | null;
  title: string;
  marketplace: Marketplace;
  url: string;
  css_selector: string | null;
  target_price_rub: number | null;
  drop_threshold_pct: number;
  last_price_rub: number | null;
  in_stock: boolean;
  last_checked_at: string | null;
  created_at?: string;
  snapshots?: CompetitorSnapshot[];
}

export interface CreateCompetitorPayload {
  title: string;
  marketplace: Marketplace;
  url: string;
  target_price_rub: number;
  drop_threshold_pct?: number;
  product_id?: number | null;
  css_selector?: string | null;
  last_price_rub?: number | null;
}

export interface CompetitorCheckResponse {
  watch_id: number;
  price_rub: number;
  in_stock: boolean;
  source?: string;
  checked_at?: string | null;
  events: string[];
  alerts_created: number;
  alerts: AlertItem[];
  triggered_alerts: AlertItem[];
  snapshot: CompetitorSnapshot;
  watch: CompetitorWatch;
}

export interface CompetitorHistoryResponse {
  watch_id: number;
  title: string;
  marketplace: Marketplace;
  target_price_rub: number;
  snapshots: CompetitorSnapshot[];
}

// --- AI Copilot, SEO & Reviews ---

export interface AiCitation {
  metric: string;
  value: string | number;
  sku?: string | null;
  label?: string;
}

export interface AiCopilotAskRequest {
  question: string;
  days?: number;
}

export interface AiCopilotResponse {
  session_id: number;
  question: string;
  answer: string;
  verified: boolean;
  citations: AiCitation[];
  mode: string;
  created_at?: string;
}

export interface AiSessionItem {
  id: number;
  session_id?: number;
  question: string;
  answer: string;
  verified: boolean;
  citations: AiCitation[];
  created_at: string;
}

export interface SeoGenerateRequest {
  product_id?: number | null;
  title?: string;
  category?: string;
  marketplace?: Marketplace;
  features?: string[];
  target_audience?: string;
}

export interface SeoGenerateResponse {
  title: string;
  seo_title?: string;
  title_length?: number;
  max_title_length?: number;
  description: string;
  bullets: string[];
  keywords: string[];
  marketplace?: Marketplace;
}

export interface ReviewItem {
  id: number;
  workspace_id?: number;
  product_id: number;
  sku?: string | null;
  product_title?: string | null;
  marketplace: Marketplace;
  author_name: string;
  rating: number;
  text: string;
  sentiment: ReviewSentiment;
  tags: string[];
  reply_text: string | null;
  replied_at: string | null;
  created_at: string;
}

export interface CreateReviewPayload {
  product_id: number;
  marketplace: Marketplace;
  author_name: string;
  rating: number;
  text: string;
}

export interface BatchReplyResponse {
  updated_count?: number;
  replied_count?: number;
  reviews: ReviewItem[];
}

// --- Alerts ---

export interface AlertItem {
  id: number;
  workspace_id?: number;
  severity: AlertSeverity;
  category: string;
  title: string;
  message: string;
  is_read: boolean;
  meta?: Record<string, unknown>;
  created_at: string;
}
