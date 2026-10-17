export type User = {
  email: string;
  display_name: string;
  currency: string;
  timezone: string;
  low_cash_threshold: number;
  is_demo: boolean;
};

export type AccountKind = "checking" | "savings" | "credit";

export type Account = {
  id: number;
  name: string;
  institution: string;
  kind: AccountKind;
  opening_balance: number;
  balance: number;
};

export type Category = { id: number; name: string; monthly_budget: number };
export type CategoryRule = { id: number; match_text: string; category: number };

export type Transaction = {
  id: number;
  date: string;
  payee: string;
  amount: number;
  notes: string;
  is_transfer: boolean;
  account: number;
  account_name: string;
  category: number | null;
  category_name: string | null;
  has_receipt: boolean;
};

export type ResultPage<T> = {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
};

export type TransactionPage = ResultPage<Transaction> & {
  money_in: number;
  money_out: number;
  uncategorized: number;
};

export type Order = {
  id: number;
  placed_at: string;
  customer: string;
  amount: number;
  channel: string;
};

export type Day = { date: string; income: number; expenses: number };

type ReportAmounts = { income: number; spending: number; net: number };

export type MonthlyReport = {
  range: { from: string; to: string };
  months: ({ month: string; incomplete: boolean } & ReportAmounts)[];
  categories: { id: number | null; name: string; months: Record<string, number>; total: number }[];
  totals: ReportAmounts;
};

export type Summary = {
  range: { from: string; to: string; days: number };
  previous_range: { from: string; to: string };
  balance: number;
  income: number;
  expenses: number;
  net: number;
  savings_rate_pct: number | null;
  changes: { income: number | null; expenses: number | null; net: number | null };
  days: Day[];
  categories: {
    id: number | null;
    name: string;
    spent: number;
    share_pct: number;
    change_pct: number | null;
  }[];
};

export type Budgets = {
  month: string;
  spent: number;
  budget: number;
  uncategorized: number;
  elapsed_pct: number;
  categories: {
    id: number;
    name: string;
    spent: number;
    budget: number;
    change_pct: number | null;
    top_payees: { name: string; value: number }[];
  }[];
};

export type Lever =
  | { type: "collect"; id: number }
  | { type: "delay"; id: number; days: number }
  | { type: "trim"; percent: number };

export type Mark = { day: number; date: string; balance: number };

export type ForecastPoint = Mark & {
  incoming: number;
  outgoing: number;
  low: number;
  high: number;
  events: { label: string; amount: number; source: string }[];
};

export type Receivable = {
  id: number;
  customer: string;
  amount: number;
  due_date: string;
  overdue_days: number;
  expected_date: string;
  paid_invoices: number;
  late_pct: number;
  typical_delay_days: number;
};

export type Payable = {
  id: number;
  payee: string;
  kind: string;
  amount: number;
  due_date: string;
  overdue_days: number;
};

export type Forecast = {
  today: string;
  days: number;
  starting_cash: number;
  threshold: number;
  daily_spending: number;
  history: { date: string; balance: number }[];
  points: ForecastPoint[];
  lowest: Mark;
  ending_balance: number;
  first_shortfall: Mark | null;
  recurring: { payee: string; amount: number; every: string; last: string }[];
  receivables: Receivable[];
  payables: Payable[];
  suggestions: {
    key: string;
    title: string;
    detail: string;
    lever: Lever;
    raises_low_by: number;
  }[];
  scenario: {
    points: { date: string; balance: number }[];
    lowest: Mark;
    ending_balance: number;
  } | null;
};

export type Alert = {
  level: "critical" | "warning" | "good";
  title: string;
  detail: string;
  href: string;
  ask: string;
};

export type Goal = {
  id: number;
  title: string;
  description: string;
  target_date: string;
  target_amount: number;
  current_amount: number;
  status: "active" | "achieved" | "overdue";
};

export type Offer = {
  id: number;
  vendor: string;
  list_price: number;
  discount_pct: number;
  net_price: number;
  distance_km: number;
  delivery_days: number;
  rating: number;
  notes: string;
};

export type Product = {
  id: number;
  name: string;
  sku: string;
  price: number;
  unit_cost: number;
  market_price: number;
  margin_pct: number;
  market_gap_pct: number;
  action: "lower" | "raise" | "hold";
  suggested_price: number;
  stock: number;
  daily_sales: number;
  lead_time_days: number;
  days_of_stock: number | null;
  reorder_point: number;
  needs_reorder: boolean;
  reorder_quantity: number;
  offers: Offer[];
  best_offer_saving: number | null;
};

export type CustomerInsights = {
  days: number;
  orders: number;
  revenue: number;
  average_order_value: number;
  customers: number;
  repeat_rate_pct: number;
  peak_hour: number | null;
  peak_day: string | null;
  by_hour: { hour: number; orders: number }[];
  by_weekday: { day: string; orders: number }[];
  channels: { name: string; orders: number; share_pct: number }[];
};

export type Market = {
  news_live: boolean;
  quotes_live: boolean;
  generated_at: number;
  indices: {
    symbol: string;
    name: string;
    price: number | null;
    change_pct: number | null;
    closes: number[];
  }[];
  news: {
    id: number;
    headline: string;
    summary: string;
    source: string;
    url: string | null;
    published: number;
    tone: "positive" | "cautious" | "mixed" | "neutral";
    themes: string[];
  }[];
};

export type ModelInfo = {
  id: string;
  name: string;
  where: "anthropic" | "local" | "ollama-cloud";
  vision: boolean;
  /** Finovo looks up figures and prepares changes for this model. */
  small: boolean;
};
export type ModelCatalog = { models: ModelInfo[]; default: string | null };

export type ChatStep = { label: string; state: "running" | "done" | "failed" };
export type ChatAction = {
  id: number;
  kind: string;
  title: string;
  details: [string, string][];
  status: "pending" | "confirmed" | "dismissed";
};
export type ChatMessage = {
  id: number | string;
  role: "user" | "assistant";
  text: string;
  steps: ChatStep[];
  error: string;
  unverified: string[];
  actions: ChatAction[];
};
export type ConversationRow = { id: number; title: string; updated_at: string };
export type Memory = { id: number; text: string; created_at: string };
