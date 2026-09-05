"use client";

import { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, Pie, PieChart, Cell } from "recharts";
import { Users, ShoppingBag, TrendingUp } from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatCurrency } from "@/lib/utils";

type HourRow = { hour: number; label: string; orders: number };

const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export default function CustomerInsightsPage() {
  const peakHour = 19;

  const hourData: HourRow[] = useMemo(() => {
    return Array.from({ length: 24 }).map((_, hour) => {
      const x = hour;
      const base = 8 + Math.sin((x / 24) * Math.PI * 2) * 2;
      const evening = Math.max(0, 1 - Math.abs(x - peakHour) / 6) * 42;
      const lunch = Math.max(0, 1 - Math.abs(x - 13) / 4) * 18;
      const orders = Math.round(base + evening + lunch);
      return { hour, label: `${hour < 10 ? `0${hour}` : hour}:00`, orders };
    });
  }, []);

  const dayOfWeekOrders = useMemo(() => {
    // Dummy: strongest demand mid-week + weekend spikes
    const vals = [72, 80, 88, 94, 90, 105, 98];
    return DAY_LABELS.map((d, i) => ({ day: d, orders: vals[i]! }));
  }, []);

  const channelDist = useMemo(() => {
    const rows = [
      { name: "Organic search", value: 42 },
      { name: "WhatsApp / referrals", value: 26 },
      { name: "Paid ads", value: 18 },
      { name: "Marketplaces", value: 14 },
    ];
    return rows;
  }, []);

  const repeatCustomerRate = 0.31; // dummy
  const avgOrderValue = 1240; // dummy INR
  const topChannel = channelDist.slice().sort((a, b) => b.value - a.value)[0]?.name ?? "—";

  const pieColors = ["#3d82f6", "#12C6FF", "#FF647F", "#FF9354"];

  return (
    <div className="max-w-screen-2xl mx-auto w-full pb-10 pt-6 space-y-6">
      <Card className="border-none drop-shadow-sm">
        <CardHeader className="gap-y-2 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-1">
            <CardTitle className="text-xl flex items-center gap-2">
              <Users className="size-5 text-blue-600" />
              Customer pattern insights (dummy)
            </CardTitle>
            <div className="text-sm text-muted-foreground">
              Peak shopping time: <b>{peakHour}:00</b>. Insights are demo-only.
            </div>
          </div>
          <div className="flex gap-2 flex-wrap">
            <Badge variant="outline">Repeat: {(repeatCustomerRate * 100).toFixed(0)}%</Badge>
            <Badge variant="secondary">AOV: {formatCurrency(avgOrderValue)}</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card className="border-none shadow-none lg:col-span-2">
              <CardHeader className="pb-3">
                <CardTitle className="text-lg flex items-center gap-2">
                  <ShoppingBag className="size-4" />
                  Orders by hour
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-0">
                <ResponsiveContainer width="100%" height={260}>
                  <BarChart data={hourData}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="label" interval={3} tick={{ fontSize: 10 }} />
                    <YAxis />
                    <Tooltip />
                    <Bar dataKey="orders" fill="#12C6FF" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card className="border-none shadow-none">
              <CardHeader className="pb-3">
                <CardTitle className="text-lg flex items-center gap-2">
                  <TrendingUp className="size-4" />
                  What this means
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-0 text-sm text-muted-foreground space-y-3">
                <div className="rounded-md border bg-slate-50 dark:bg-slate-900/30 p-3">
                  Your customers buy more around {peakHour}:00. Plan promotions and live support for this window.
                </div>
                <div className="space-y-2">
                  <div><b>Top channel:</b> {topChannel}</div>
                  <div><b>Repeat rate:</b> {(repeatCustomerRate * 100).toFixed(0)}% (dummy)</div>
                  <div><b>Action:</b> increase retention offers (bundle / loyalty points) for repeat buyers.</div>
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card className="border-none shadow-none">
              <CardHeader className="pb-3">
                <CardTitle className="text-lg">Orders by day</CardTitle>
              </CardHeader>
              <CardContent className="pt-0">
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart data={dayOfWeekOrders}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="day" />
                    <YAxis />
                    <Tooltip />
                    <Bar dataKey="orders" fill="#3d82f6" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card className="border-none shadow-none">
              <CardHeader className="pb-3">
                <CardTitle className="text-lg">Channel mix</CardTitle>
              </CardHeader>
              <CardContent className="pt-0">
                <ResponsiveContainer width="100%" height={240}>
                  <PieChart>
                    <Pie
                      data={channelDist}
                      dataKey="value"
                      nameKey="name"
                      outerRadius={90}
                      innerRadius={55}
                      paddingAngle={3}
                      isAnimationActive={false}
                    >
                      {channelDist.map((_, idx) => (
                        <Cell key={idx} fill={pieColors[idx % pieColors.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

