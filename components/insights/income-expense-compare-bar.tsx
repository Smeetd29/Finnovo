"use client";

import { format } from "date-fns";
import {
  Bar,
  BarChart,
  CartesianGrid,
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

export function IncomeExpenseCompareBar({
  days = [],
}: {
  days?: DayRow[];
}) {
  const chartData = days.slice(-12).map((d) => ({
    date: d.date,
    income: d.income,
    expenses: d.expenses,
  }));

  return (
    <Card className="border-none drop-shadow-sm">
      <CardHeader className="pb-4">
        <CardTitle className="text-xl line-clamp-1">Income vs expenses</CardTitle>
      </CardHeader>
      <CardContent>
        {chartData.length === 0 ? (
          <div className="h-[260px] flex items-center justify-center">No data</div>
        ) : (
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={chartData}>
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
                content={(props: any) => {
                  const active = props?.active;
                  if (!active || !props.payload || !props.payload.length) return null;
                  const row = props.payload[0]?.payload;
                  return (
                    <div className="rounded-sm bg-white shadow-sm border px-3 py-2">
                      <div className="text-sm text-muted-foreground">
                        {format(toDate(row?.date), "MMM dd, yyyy")}
                      </div>
                      <div className="text-sm font-medium">
                        Income: {formatCurrency(row?.income ?? 0)}
                      </div>
                      <div className="text-sm font-medium">
                        Expenses: {formatCurrency(row?.expenses ?? 0)}
                      </div>
                    </div>
                  );
                }}
              />
              <Bar dataKey="income" fill="#3d82f6" radius={[4, 4, 0, 0]} />
              <Bar dataKey="expenses" fill="#f43f5e" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </CardContent>
    </Card>
  );
}

export function IncomeExpenseCompareBarLoading() {
  return (
    <Card className="border-none drop-shadow-sm">
      <CardHeader className="pb-4">
        <Skeleton className="h-8 w-72" />
      </CardHeader>
      <CardContent>
        <div className="h-[260px] w-full flex items-center justify-center">
          <Skeleton className="h-6 w-32" />
        </div>
      </CardContent>
    </Card>
  );
}

