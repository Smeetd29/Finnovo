import { DashboardPageShell } from "@/components/dashboard/dashboard-page-shell";
import { CategoryDetailCards } from "@/components/dashboard/category-detail-cards";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { HARDCODED_DASHBOARD_SUMMARY } from "@/lib/hardcoded-dashboard-summary";
import { formatCurrencyDetailed } from "@/lib/utils";

export default function CategoriesPage() {
  const { categoryInsights } = HARDCODED_DASHBOARD_SUMMARY;
  const total = categoryInsights.reduce((s, c) => s + c.value, 0);
  const totalBudget = categoryInsights.reduce((s, c) => s + c.budget, 0);

  return (
    <DashboardPageShell
      title="Categories"
      description="Spending, budgets, and subcategories — same demo data as your overview."
    >
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Card className="border border-slate-200/80 bg-white shadow-sm">
          <CardHeader className="pb-2">
            <CardDescription>Tracked spend</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {formatCurrencyDetailed(total)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card className="border border-slate-200/80 bg-white shadow-sm">
          <CardHeader className="pb-2">
            <CardDescription>Combined budget</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {formatCurrencyDetailed(totalBudget)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card className="border border-slate-200/80 bg-white shadow-sm">
          <CardHeader className="pb-2">
            <CardDescription>Headroom</CardDescription>
            <CardTitle
              className={`text-2xl tabular-nums ${
                totalBudget - total >= 0 ? "text-emerald-700" : "text-rose-700"
              }`}
            >
              {formatCurrencyDetailed(totalBudget - total)}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      <CategoryDetailCards insights={categoryInsights} />
    </DashboardPageShell>
  );
}
