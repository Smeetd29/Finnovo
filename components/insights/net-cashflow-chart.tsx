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

import { formatCurrency } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

type DayRow = {
  date: string | number;
  income: number;
  expenses: number;
};

function toDate(d: string | number | Date) {
  if (d instanceof Date) return d;
  return typeof d === "number" ? new Date(d) : new Date(d);
}

type TooltipRow = {
  active?: boolean;
  payload?: Array<{ value?: number; payload?: any }>;
  label?: any;
};

export function NetCashflowChart({
  days = [],
}: {
  days?: DayRow[];
}) {
  const chartData = days.slice(-25).map((d) => ({
    date: d.date,
    net: d.income - d.expenses,
  }));

  return (
    <Card className="border-none drop-shadow-sm">
      <CardHeader className="pb-4">
        <CardTitle className="text-xl line-clamp-1">Net cashflow</CardTitle>
      </CardHeader>
      <CardContent>
        {chartData.length === 0 ? (
          <div className="h-[260px] flex items-center justify-center">
            No data
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis
                axisLine={false}
                tickLine={false}
                dataKey="date"
                tickFormatter={(value) => format(toDate(value), "dd MMM")}
                style={{ fontSize: "12px" }}
                tickMargin={10}
              />
              <YAxis tickFormatter={(v) => formatCurrency(v)} width={80} />
              <Tooltip
                content={(props: TooltipRow) => {
                  if (!props.active || !props.payload || !props.payload.length)
                    return null;
                  const row = props.payload[0]!;
                  const date = toDate(row.payload?.date ?? props.label);
                  return (
                    <div className="rounded-sm bg-white shadow-sm border px-3 py-2">
                      <div className="text-sm text-muted-foreground">
                        {format(date, "MMM dd, yyyy")}
                      </div>
                      <div className="text-sm font-medium">
                        Net: {formatCurrency(row.value ?? 0)}
                      </div>
                    </div>
                  );
                }}
              />
              <Line type="monotone" dataKey="net" stroke="#3d82f6" strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        )}
      </CardContent>
    </Card>
  );
}

export function NetCashflowChartLoading() {
  return (
    <Card className="border-none drop-shadow-sm">
      <CardHeader className="pb-4">
        <Skeleton className="h-8 w-56" />
      </CardHeader>
      <CardContent>
        <div className="h-[260px] w-full flex items-center justify-center">
          <Skeleton className="h-6 w-32" />
        </div>
      </CardContent>
    </Card>
  );
}

