"use client";

import { format } from "date-fns";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCurrencyDetailed } from "@/lib/utils";

type DayRow = { date: number; income: number; expenses: number };

export function OverviewDailyIncomeExpenseBars({ days }: { days: DayRow[] }) {
  const data = days.slice(-10).map((d) => ({
    date: d.date,
    income: d.income,
    expenses: d.expenses,
  }));

  return (
    <Card className="border border-slate-200/90 bg-gradient-to-b from-white to-slate-50/80 shadow-sm">
      <CardHeader className="pb-2">
        <CardTitle className="text-base font-semibold">Income vs expenses</CardTitle>
        <CardDescription className="text-xs">Last 10 days — compare inflows and outflows</CardDescription>
      </CardHeader>
      <CardContent className="pt-0">
        <ResponsiveContainer width="100%" height={240}>
          <BarChart data={data} barGap={2} barCategoryGap="12%">
            <CartesianGrid strokeDasharray="3 3" className="stroke-slate-200/80" vertical={false} />
            <XAxis
              dataKey="date"
              tickFormatter={(v) => format(new Date(v), "MMM d")}
              tick={{ fontSize: 10 }}
              tickLine={false}
              axisLine={false}
            />
            <YAxis
              tickFormatter={(v) => formatCurrencyDetailed(v)}
              width={56}
              tick={{ fontSize: 10 }}
              tickLine={false}
              axisLine={false}
            />
            <Tooltip
              content={({ active, payload, label }) => {
                if (!active || !payload?.length) return null;
                const row = payload[0]?.payload as {
                  date: number;
                  income: number;
                  expenses: number;
                };
                return (
                  <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg">
                    <div className="text-muted-foreground">
                      {format(new Date(Number(label)), "MMM d, yyyy")}
                    </div>
                    <div className="font-medium text-blue-600">
                      Income {formatCurrencyDetailed(row.income)}
                    </div>
                    <div className="font-medium text-pink-600">
                      Expenses {formatCurrencyDetailed(row.expenses)}
                    </div>
                  </div>
                );
              }}
            />
            <Legend
              wrapperStyle={{ fontSize: "12px", paddingTop: 8 }}
              formatter={(value) => (value === "income" ? "Income" : "Expenses")}
            />
            <Bar dataKey="income" fill="#3b82f6" radius={[4, 4, 0, 0]} maxBarSize={28} />
            <Bar dataKey="expenses" fill="#e879a9" radius={[4, 4, 0, 0]} maxBarSize={28} />
          </BarChart>
        </ResponsiveContainer>
      </CardContent>
    </Card>
  );
}
