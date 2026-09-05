"use client";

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

type CategoryRow = {
  name: string;
  value: number;
};

export function CategoryContributionBar({
  categories = [],
}: {
  categories?: CategoryRow[];
}) {
  const top = [...categories]
    .sort((a, b) => b.value - a.value)
    .slice(0, 6)
    .map((c) => ({ name: c.name, value: c.value }));

  return (
    <Card className="border-none drop-shadow-sm">
      <CardHeader className="pb-4">
        <CardTitle className="text-xl line-clamp-1">Top category contribution</CardTitle>
      </CardHeader>
      <CardContent>
        {top.length === 0 ? (
          <div className="h-[260px] flex items-center justify-center">No data</div>
        ) : (
          <ResponsiveContainer width="100%" height={260}>
            <BarChart
              data={top}
              layout="vertical"
              margin={{ top: 5, right: 15, left: 0, bottom: 5 }}
            >
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis type="number" tickFormatter={(v) => formatCurrency(v)} />
              <YAxis
                type="category"
                dataKey="name"
                width={110}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip
                content={(props: any) => {
                  if (!props?.active || !props?.payload?.length) return null;
                  const row = props.payload[0].payload;
                  return (
                    <div className="rounded-sm bg-white shadow-sm border px-3 py-2">
                      <div className="text-sm text-muted-foreground">
                        {row.name}
                      </div>
                      <div className="text-sm font-medium">
                        {formatCurrency(row.value ?? 0)}
                      </div>
                    </div>
                  );
                }}
              />
              <Bar dataKey="value" fill="#12C6FF" radius={[6, 6, 6, 6]} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </CardContent>
    </Card>
  );
}

export function CategoryContributionBarLoading() {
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

