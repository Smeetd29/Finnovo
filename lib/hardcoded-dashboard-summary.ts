import { eachDayOfInterval, subDays } from "date-fns";

/** Static demo data for overview charts/cards — no network, no keys. */
function buildDays() {
  const end = new Date();
  const start = subDays(end, 29);
  return eachDayOfInterval({ start, end }).map((date, i) => ({
    date: date.getTime(),
    income: 180 + (i % 11) * 12 + (i % 3) * 5,
    expenses: 95 + (i % 9) * 10 + (i % 4) * 7,
  }));
}

export type CategoryInsight = {
  id: string;
  name: string;
  value: number;
  budget: number;
  /** Percent change vs prior period (negative = spent less than before). */
  changeVsPriorPct: number;
  subcategories: { name: string; value: number }[];
};

export const CATEGORY_INSIGHTS: CategoryInsight[] = [
  {
    id: "housing",
    name: "Housing & rent",
    value: 2_400,
    budget: 2_500,
    changeVsPriorPct: -1.2,
    subcategories: [
      { name: "Rent", value: 2_200 },
      { name: "Renters insurance", value: 200 },
    ],
  },
  {
    id: "food",
    name: "Food & dining",
    value: 890,
    budget: 950,
    changeVsPriorPct: 3.4,
    subcategories: [
      { name: "Groceries", value: 520 },
      { name: "Restaurants", value: 240 },
      { name: "Coffee & snacks", value: 130 },
    ],
  },
  {
    id: "utilities",
    name: "Utilities",
    value: 310,
    budget: 340,
    changeVsPriorPct: -4.0,
    subcategories: [
      { name: "Electric", value: 140 },
      { name: "Gas", value: 95 },
      { name: "Internet & phone", value: 75 },
    ],
  },
  {
    id: "transport",
    name: "Transport",
    value: 245,
    budget: 300,
    changeVsPriorPct: 6.1,
    subcategories: [
      { name: "Fuel", value: 140 },
      { name: "Parking & tolls", value: 65 },
      { name: "Transit", value: 40 },
    ],
  },
  {
    id: "health",
    name: "Health & fitness",
    value: 185,
    budget: 200,
    changeVsPriorPct: 0.5,
    subcategories: [
      { name: "Gym", value: 45 },
      { name: "Pharmacy", value: 90 },
      { name: "Copays", value: 50 },
    ],
  },
  {
    id: "other",
    name: "Other",
    value: 120,
    budget: 150,
    changeVsPriorPct: -8.0,
    subcategories: [
      { name: "Subscriptions", value: 65 },
      { name: "Misc", value: 55 },
    ],
  },
];

export const HARDCODED_DASHBOARD_SUMMARY = {
  remainingAmount: 4_521.75,
  remainingChange: 5.24,
  incomeAmount: 12_800.5,
  incomeChange: 2.18,
  expensesAmount: -8_278.75,
  expensesChange: -1.42,
  categories: CATEGORY_INSIGHTS.map((c) => ({ name: c.name, value: c.value })),
  categoryInsights: CATEGORY_INSIGHTS,
  days: buildDays(),
};

export type DashboardSummaryData = typeof HARDCODED_DASHBOARD_SUMMARY;
