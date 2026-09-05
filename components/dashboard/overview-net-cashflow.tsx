"use client";

import { format } from "date-fns";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCurrencyDetailed } from "@/lib/utils";

type DayRow = { date: number; income: number; expenses: number };

export function OverviewNetCashflowChart({ days }: { days: DayRow[] }) {
  const data = days.slice(-21).map((d) => ({
    date: d.date,
    net: d.income - d.expenses,
  }));

  return (
    <Card className="border border-slate-200/90 bg-gradient-to-b from-white to-slate-50/80 shadow-sm">
      <CardHeader className="pb-2">
        <CardTitle className="text-base font-semibold">Net cashflow</CardTitle>
        <CardDescription className="text-xs">
          Daily net (income − expenses) over the last 3 weeks
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-0">
        <ResponsiveContainer width="100%" height={220}>
          <LineChart data={data}>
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
              width={64}
              tick={{ fontSize: 10 }}
              tickLine={false}
              axisLine={false}
            />
            <Tooltip
              content={({ active, payload, label }) => {
                if (!active || !payload?.length) return null;
                const net = payload[0]?.value as number;
                return (
                  <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg">
                    <div className="text-muted-foreground">
                      {format(new Date(Number(label)), "EEE, MMM d")}
                    </div>
                    <div className="font-semibold text-slate-900">
                      Net {formatCurrencyDetailed(net)}
                    </div>
                  </div>
                );
              }}
            />
            <Line
              type="monotone"
              dataKey="net"
              stroke="#0ea5e9"
              strokeWidth={2.5}
              dot={false}
              activeDot={{ r: 4 }}
            />
          </LineChart>
        </ResponsiveContainer>
      </CardContent>
    </Card>
  );
}
