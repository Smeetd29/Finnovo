"use client";

import { format } from "date-fns";
import { useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatCurrencyDetailed } from "@/lib/utils";

type DayRow = { date: number; income: number; expenses: number };

function toDate(v: number) {
  return new Date(v);
}

export function TransactionsAreaChart({ days }: { days: DayRow[] }) {
  const [kind, setKind] = useState<"area" | "line">("area");
  const data = days.map((d) => ({
    date: d.date,
    income: d.income,
    expenses: d.expenses,
  }));

  const axis = (
    <>
      <CartesianGrid strokeDasharray="3 3" className="stroke-slate-200" />
      <XAxis
        dataKey="date"
        tickFormatter={(v) => format(toDate(v), "MMM d")}
        tick={{ fontSize: 11 }}
        tickLine={false}
        axisLine={false}
      />
      <YAxis
        tickFormatter={(v) => formatCurrencyDetailed(v)}
        width={72}
        tick={{ fontSize: 11 }}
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
            <div className="rounded-md border bg-white px-3 py-2 text-sm shadow-md">
              <div className="text-muted-foreground">
                {format(toDate(Number(label)), "MMM d, yyyy")}
              </div>
              <div className="font-medium text-blue-600">
                Income: {formatCurrencyDetailed(row.income)}
              </div>
              <div className="font-medium text-pink-600">
                Expenses: {formatCurrencyDetailed(row.expenses)}
              </div>
            </div>
          );
        }}
      />
    </>
  );

  return (
    <Card
      id="transactions"
      className="h-full border border-slate-200/90 bg-gradient-to-b from-white to-slate-50/80 shadow-sm"
    >
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <div>
          <CardTitle className="text-lg font-semibold tracking-tight">Cash activity</CardTitle>
          <p className="text-xs text-muted-foreground">Income and expenses over time</p>
        </div>
        <Select value={kind} onValueChange={(v) => setKind(v as "area" | "line")}>
          <SelectTrigger className="h-8 w-[130px] text-xs">
            <SelectValue placeholder="Chart type" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="area">Area chart</SelectItem>
            <SelectItem value="line">Line chart</SelectItem>
          </SelectContent>
        </Select>
      </CardHeader>
      <CardContent className="pt-0">
        <ResponsiveContainer width="100%" height={280}>
          {kind === "area" ? (
            <AreaChart data={data}>
              <defs>
                <linearGradient id="colorIncome" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="#3b82f6" stopOpacity={0.02} />
                </linearGradient>
                <linearGradient id="colorExpenses" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#ec4899" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="#ec4899" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              {axis}
              <Area
                type="monotone"
                dataKey="income"
                stroke="#3b82f6"
                strokeWidth={2}
                fillOpacity={1}
                fill="url(#colorIncome)"
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="expenses"
                stroke="#ec4899"
                strokeWidth={2}
                fillOpacity={1}
                fill="url(#colorExpenses)"
                isAnimationActive={false}
              />
            </AreaChart>
          ) : (
            <LineChart data={data}>
              {axis}
              <Line
                type="monotone"
                dataKey="income"
                stroke="#3b82f6"
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="expenses"
                stroke="#ec4899"
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
            </LineChart>
          )}
        </ResponsiveContainer>
      </CardContent>
    </Card>
  );
}
