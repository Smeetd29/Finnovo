"use client";

import { ChevronRight } from "lucide-react";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import type { CategoryInsight } from "@/lib/hardcoded-dashboard-summary";
import { cn, formatCurrencyDetailed } from "@/lib/utils";

const COLORS = ["#1e40af", "#0ea5e9", "#ec4899", "#f97316", "#8b5cf6", "#64748b"];

export function CategoryDetailCards({ insights }: { insights: CategoryInsight[] }) {
  const [openId, setOpenId] = useState<string | null>(insights[0]?.id ?? null);

  const totalSpend = insights.reduce((s, c) => s + c.value, 0);

  return (
    <Card className="border border-slate-200/90 bg-white shadow-sm">
      <CardHeader className="pb-3">
        <CardTitle className="text-lg font-semibold tracking-tight">Category breakdown</CardTitle>
        <CardDescription>
          Drill into subcategories, budgets, and period-over-period change. Demo data only.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {insights.map((cat, idx) => {
          const share = totalSpend > 0 ? (cat.value / totalSpend) * 100 : 0;
          const budgetPct = cat.budget > 0 ? Math.min(100, (cat.value / cat.budget) * 100) : 0;
          const over = cat.value > cat.budget;
          const expanded = openId === cat.id;

          return (
            <div
              key={cat.id}
              className={cn(
                "overflow-hidden rounded-xl border transition-shadow",
                expanded
                  ? "border-blue-200 bg-blue-50/40 shadow-md"
                  : "border-slate-100 bg-slate-50/40 hover:border-slate-200",
              )}
            >
              <button
                type="button"
                onClick={() => setOpenId(expanded ? null : cat.id)}
                className="flex w-full items-start gap-3 p-4 text-left"
              >
                <span
                  className="mt-1 size-3 shrink-0 rounded-full"
                  style={{ backgroundColor: COLORS[idx % COLORS.length] }}
                />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{cat.name}</span>
                    <span className="tabular-nums text-sm font-semibold text-slate-800">
                      {formatCurrencyDetailed(cat.value)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span>{share.toFixed(1)}% of total spend</span>
                    <span>·</span>
                    <span>Budget {formatCurrencyDetailed(cat.budget)}</span>
                    <Badge variant="outline" className="font-normal">
                      {cat.changeVsPriorPct >= 0 ? "+" : ""}
                      {cat.changeVsPriorPct.toFixed(1)}% vs prior
                    </Badge>
                  </div>
                  <Progress
                    value={budgetPct}
                    className={cn(
                      "h-2",
                      over ? "bg-rose-100 [&>div]:bg-rose-500" : "bg-slate-200/80 [&>div]:bg-blue-600",
                    )}
                  />
                </div>
                <ChevronRight
                  className={cn(
                    "mt-1 size-5 shrink-0 text-slate-400 transition-transform",
                    expanded && "rotate-90",
                  )}
                />
              </button>
              {expanded ? (
                <div className="space-y-2 border-t border-slate-100 bg-white/60 px-4 py-3 pl-[3.25rem]">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Subcategories
                  </p>
                  <ul className="space-y-2">
                    {cat.subcategories.map((sub) => {
                      const subPct = cat.value > 0 ? (sub.value / cat.value) * 100 : 0;
                      return (
                        <li
                          key={sub.name}
                          className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 bg-white px-3 py-2 text-sm"
                        >
                          <span className="text-slate-700">{sub.name}</span>
                          <span className="tabular-nums text-slate-600">
                            {formatCurrencyDetailed(sub.value)}
                            <span className="ml-2 text-xs text-muted-foreground">
                              ({subPct.toFixed(0)}%)
                            </span>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
