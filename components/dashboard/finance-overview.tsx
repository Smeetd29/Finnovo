"use client";

import { CalendarRange, PiggyBank, TrendingDown, TrendingUp } from "lucide-react";

import { Card, CardContent } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { HARDCODED_DASHBOARD_SUMMARY } from "@/lib/hardcoded-dashboard-summary";
import { formatCurrencyDetailed } from "@/lib/utils";

import { CategoriesDonutChart } from "./categories-donut-chart";
import { CategoryDetailCards } from "./category-detail-cards";
import { OverviewDailyIncomeExpenseBars } from "./overview-daily-bars";
import { OverviewNetCashflowChart } from "./overview-net-cashflow";
import { TransactionsAreaChart } from "./transactions-area-chart";

export function FinanceOverview() {
  const s = HARDCODED_DASHBOARD_SUMMARY;
  const insights = s.categoryInsights;

  const remainingPct = Math.round(s.remainingChange);
  const incomePct = Math.round(s.incomeChange);
  const expensesPct = Math.round(s.expensesChange);

  const netFlow = s.incomeAmount + s.expensesAmount;
  const savingsRate =
    s.incomeAmount !== 0 ? Math.round((netFlow / s.incomeAmount) * 1000) / 10 : 0;

  return (
    <div className="pb-14">
      <div className="bg-gradient-to-br from-[#1a6fd8] via-[#1e74e0] to-[#1565c8] px-4 pb-12 pt-7 text-white lg:px-6">
        <div className="mx-auto max-w-screen-2xl space-y-7">
          <div className="space-y-2">
            <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">
              Welcome Back, Noivern <span aria-hidden>👋</span>
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-white/85 md:text-base">
              This is your Financial Overview Report — cash flow, spending mix, and category detail
              in one place.
            </p>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <Select defaultValue="all">
              <SelectTrigger className="h-10 w-full border-white/25 bg-white/10 text-white sm:w-[220px] [&_svg]:text-white">
                <SelectValue placeholder="Account" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All accounts</SelectItem>
                <SelectItem value="checking">Everyday Checking</SelectItem>
                <SelectItem value="savings">High-Yield Savings</SelectItem>
              </SelectContent>
            </Select>

            <button
              type="button"
              className="flex h-10 w-full items-center justify-center gap-2 rounded-md border border-white/25 bg-white/10 px-4 text-sm font-medium text-white backdrop-blur-sm transition hover:bg-white/15 sm:w-auto"
            >
              <CalendarRange className="size-4 opacity-90" />
              Feb 23 – Mar 25, 2026
            </button>
          </div>
        </div>
      </div>

      <div className="mx-auto -mt-10 max-w-screen-2xl space-y-8 px-4 lg:px-6">
        <div id="overview" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Card className="border border-slate-200/80 bg-white shadow-md shadow-slate-200/40">
            <CardContent className="p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-medium text-muted-foreground">Remaining</p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums tracking-tight text-slate-900">
                    {formatCurrencyDetailed(s.remainingAmount)}
                  </p>
                  <p className="mt-2 text-sm font-medium text-emerald-600">
                    +{remainingPct}% from last period
                  </p>
                </div>
                <TrendingUp className="size-8 shrink-0 text-emerald-500/90" strokeWidth={1.5} />
              </div>
            </CardContent>
          </Card>

          <Card className="border border-slate-200/80 bg-white shadow-md shadow-slate-200/40">
            <CardContent className="p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-medium text-muted-foreground">Income</p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums tracking-tight text-slate-900">
                    {formatCurrencyDetailed(s.incomeAmount)}
                  </p>
                  <p className="mt-2 text-sm font-medium text-emerald-600">
                    +{incomePct}% from last period
                  </p>
                </div>
                <TrendingUp className="size-8 shrink-0 text-blue-500/90" strokeWidth={1.5} />
              </div>
            </CardContent>
          </Card>

          <Card className="border border-slate-200/80 bg-white shadow-md shadow-slate-200/40">
            <CardContent className="p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-medium text-muted-foreground">Expenses</p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums tracking-tight text-slate-900">
                    {formatCurrencyDetailed(s.expensesAmount)}
                  </p>
                  <p className="mt-2 text-sm font-medium text-rose-600">
                    {expensesPct}% from last period
                  </p>
                </div>
                <TrendingDown className="size-8 shrink-0 text-sky-400/90" strokeWidth={1.5} />
              </div>
            </CardContent>
          </Card>

          <Card className="border border-slate-200/80 bg-white shadow-md shadow-slate-200/40">
            <CardContent className="p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-medium text-muted-foreground">Savings rate</p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums tracking-tight text-slate-900">
                    {savingsRate}%
                  </p>
                  <p className="mt-2 text-sm text-muted-foreground">
                    Of income after spending
                  </p>
                </div>
                <PiggyBank className="size-8 shrink-0 text-violet-500/90" strokeWidth={1.5} />
              </div>
            </CardContent>
          </Card>
        </div>

        <section className="space-y-3">
          <div className="flex items-end justify-between gap-4 border-b border-slate-200/80 pb-2">
            <div>
              <h2 className="text-lg font-semibold tracking-tight text-slate-900">Cash flow</h2>
              <p className="text-sm text-muted-foreground">
                Inflows, outflows, and net balance over time
              </p>
            </div>
          </div>
          <div className="grid gap-6 lg:grid-cols-5">
            <div className="lg:col-span-3">
              <TransactionsAreaChart days={s.days} />
            </div>
            <div className="space-y-6 lg:col-span-2">
              <OverviewNetCashflowChart days={s.days} />
              <OverviewDailyIncomeExpenseBars days={s.days} />
            </div>
          </div>
        </section>

        <section className="space-y-3">
          <div className="flex items-end justify-between gap-4 border-b border-slate-200/80 pb-2">
            <div>
              <h2 className="text-lg font-semibold tracking-tight text-slate-900">
                Spending & categories
              </h2>
              <p className="text-sm text-muted-foreground">
                Where money went, against budget, with subcategory detail
              </p>
            </div>
          </div>
          <div className="grid gap-6 lg:grid-cols-5">
            <div className="lg:col-span-2">
              <CategoriesDonutChart categories={s.categories} insights={insights} />
            </div>
            <div className="lg:col-span-3">
              <CategoryDetailCards insights={insights} />
            </div>
          </div>
        </section>

        <div id="accounts" className="sr-only" aria-hidden>
          Accounts anchor
        </div>
        <div id="settings" className="sr-only" aria-hidden>
          Settings anchor
        </div>
      </div>
    </div>
  );
}
