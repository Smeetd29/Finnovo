"use client";

import { useMemo, useState } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { CategoryInsight } from "@/lib/hardcoded-dashboard-summary";
import { cn, formatCurrencyDetailed } from "@/lib/utils";

type SimpleCat = { name: string; value: number };

const COLORS = ["#1e40af", "#0ea5e9", "#ec4899", "#f97316", "#8b5cf6", "#64748b"];

export function CategoriesDonutChart({
  categories,
  insights,
}: {
  categories: SimpleCat[];
  insights?: CategoryInsight[];
}) {
  const [kind, setKind] = useState<"pie" | "bars">("pie");

  const data = useMemo(() => {
    const t = categories.reduce((s, c) => s + c.value, 0);
    return categories.map((c) => ({
      ...c,
      pct: t > 0 ? Math.round((c.value / t) * 100) : 0,
    }));
  }, [categories]);

  const insightRows = insights ?? [];

  return (
    <Card
      id="categories"
      className="h-full border border-slate-200/90 bg-gradient-to-b from-white to-slate-50/70 shadow-sm"
    >
      <CardHeader className="flex flex-row items-start justify-between space-y-0 pb-2">
        <div className="space-y-1">
          <CardTitle className="text-lg font-semibold tracking-tight">Categories</CardTitle>
          <CardDescription className="text-xs leading-relaxed">
            Share of spending and budget utilization for this period
          </CardDescription>
        </div>
        <Select value={kind} onValueChange={(v) => setKind(v as "pie" | "bars")}>
          <SelectTrigger className="h-8 w-[118px] text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="pie">Donut</SelectItem>
            <SelectItem value="bars">Budget bars</SelectItem>
          </SelectContent>
        </Select>
      </CardHeader>
      <CardContent className="pt-0">
        {kind === "pie" ? (
          <div className="flex flex-col items-stretch gap-6 lg:flex-row lg:items-center">
            <div className="min-h-[240px] flex-1 lg:max-w-[55%]">
              <ResponsiveContainer width="100%" height={260}>
                <PieChart>
                  <Pie
                    data={data}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={58}
                    outerRadius={92}
                    paddingAngle={2}
                    isAnimationActive={false}
                  >
                    {data.map((_, idx) => (
                      <Cell key={idx} fill={COLORS[idx % COLORS.length]} stroke="white" strokeWidth={2} />
                    ))}
                  </Pie>
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const row = payload[0]!.payload as { name: string; value: number; pct: number };
                      return (
                        <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm shadow-lg">
                          <div className="font-semibold text-slate-900">{row.name}</div>
                          <div className="text-muted-foreground">
                            {formatCurrencyDetailed(row.value)} · {row.pct}% of spend
                          </div>
                        </div>
                      );
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <ul className="flex w-full flex-col gap-2.5 text-sm lg:max-w-[45%]">
              {data.map((c, idx) => (
                <li
                  key={c.name}
                  className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 bg-white/80 px-3 py-2"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className="size-3 shrink-0 rounded-full ring-2 ring-white"
                      style={{ backgroundColor: COLORS[idx % COLORS.length] }}
                    />
                    <span className="truncate font-medium text-slate-800">{c.name}</span>
                  </span>
                  <span className="shrink-0 tabular-nums text-slate-600">
                    <span className="font-semibold text-slate-900">{c.pct}%</span>
                    <span className="ml-1 text-xs text-muted-foreground">
                      {formatCurrencyDetailed(c.value)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : insightRows.length > 0 ? (
          <div className="space-y-4">
            {insightRows.map((row, idx) => {
              const pctOfBudget = row.budget > 0 ? Math.min(100, (row.value / row.budget) * 100) : 0;
              const over = row.value > row.budget;
              return (
                <div key={row.id} className="space-y-2 rounded-xl border border-slate-100 bg-white p-3">
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="flex items-center gap-2 font-medium text-slate-800">
                      <span
                        className="size-2.5 rounded-full"
                        style={{ backgroundColor: COLORS[idx % COLORS.length] }}
                      />
                      {row.name}
                    </span>
                    <span className="tabular-nums text-slate-600">
                      {formatCurrencyDetailed(row.value)}
                      <span className="text-muted-foreground"> / {formatCurrencyDetailed(row.budget)}</span>
                    </span>
                  </div>
                  <Progress
                    value={pctOfBudget}
                    className={cn("h-2.5", over ? "bg-rose-100 [&>div]:bg-rose-500" : "bg-slate-100")}
                  />
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>{pctOfBudget.toFixed(0)}% of budget</span>
                    <Badge variant={over ? "destructive" : "secondary"} className="text-[10px] font-normal">
                      {row.changeVsPriorPct >= 0 ? "+" : ""}
                      {row.changeVsPriorPct.toFixed(1)}% vs prior
                    </Badge>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Add category insights to see budget bars.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
