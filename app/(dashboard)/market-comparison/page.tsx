"use client";

import { useMemo, useState } from "react";
import { TrendingDown, TrendingUp } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { formatCurrency } from "@/lib/utils";

type ProductRow = {
  id: string;
  product: string;
  ourPrice: number;
  marketPrice: number;
  demandIndex: number; // dummy 0-100
  marginPct: number; // dummy 0-100
};

const DUMMY_PRODUCTS: ProductRow[] = [
  { id: "p1", product: "Product A", ourPrice: 520, marketPrice: 480, demandIndex: 78, marginPct: 36 },
  { id: "p2", product: "Product B", ourPrice: 310, marketPrice: 330, demandIndex: 55, marginPct: 42 },
  { id: "p3", product: "Product C", ourPrice: 210, marketPrice: 195, demandIndex: 63, marginPct: 28 },
  { id: "p4", product: "Product D", ourPrice: 150, marketPrice: 165, demandIndex: 41, marginPct: 18 },
];

function recFromDiffPct(diffPct: number) {
  // diffPct = (our - market)/market*100
  if (diffPct > 3) return { action: "Decrease price", tone: "down" as const, pct: Math.min(10, Math.round(diffPct)) };
  if (diffPct < -3) return { action: "Increase price (or hold)", tone: "up" as const, pct: Math.min(10, Math.round(Math.abs(diffPct))) };
  return { action: "Hold price", tone: "hold" as const, pct: 0 };
}

export default function MarketComparisonPage() {
  const [threshold] = useState(3); // fixed for speed

  const rows = useMemo(() => {
    return DUMMY_PRODUCTS.map((p) => {
      const diffPct = ((p.ourPrice - p.marketPrice) / p.marketPrice) * 100;
      const rec =
        diffPct > threshold
          ? { action: "Decrease price", tone: "down" as const, pct: Math.min(12, Math.round(diffPct)) }
          : diffPct < -threshold
            ? { action: "Increase price", tone: "up" as const, pct: Math.min(12, Math.round(Math.abs(diffPct))) }
            : { action: "Hold price", tone: "hold" as const, pct: 0 };

      const recommendedPrice =
        rec.tone === "down"
          ? Math.round(p.ourPrice * (1 - rec.pct / 100))
          : rec.tone === "up"
            ? Math.round(p.ourPrice * (1 + rec.pct / 100))
            : p.ourPrice;

      return { ...p, diffPct, rec, recommendedPrice };
    });
  }, [threshold]);

  const chartData = useMemo(
    () =>
      rows.map((r) => ({
        product: r.product,
        ourPrice: r.ourPrice,
        marketPrice: r.marketPrice,
      })),
    [rows],
  );

  return (
    <div className="max-w-screen-2xl mx-auto w-full pb-10 pt-6 space-y-6">
      <Card className="border-none drop-shadow-sm">
        <CardHeader className="gap-y-2 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-1">
            <CardTitle className="text-xl">Market comparison</CardTitle>
            <div className="text-sm text-muted-foreground">
              Recommendation to adjust price (dummy data): if you are priced above the market, decrease; below, increase/hold.
            </div>
          </div>
          <div className="flex gap-2">
            <Badge variant="outline">Threshold ±{threshold}%</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          <Card className="border-none shadow-none">
            <CardHeader className="pb-3">
              <CardTitle className="text-lg">Our vs market price</CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              <ResponsiveContainer width="100%" height={280}>
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="product" tick={{ fontSize: 11 }} />
                  <YAxis tickFormatter={(v) => formatCurrency(v)} width={80} />
                  <Tooltip />
                  <Bar dataKey="ourPrice" fill="#3d82f6" radius={[4,4,0,0]} />
                  <Bar dataKey="marketPrice" fill="#f43f5e" radius={[4,4,0,0]} />
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>

          <Card className="border-none shadow-none">
            <CardHeader className="pb-3">
              <CardTitle className="text-lg">Recommended actions</CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              <Table>
                <TableHead>
                  <TableRow>
                    <TableCell>Product</TableCell>
                    <TableCell>Our price</TableCell>
                    <TableCell>Market price</TableCell>
                    <TableCell>Diff</TableCell>
                    <TableCell>Recommendation</TableCell>
                    <TableCell>New price (suggested)</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="font-medium">{r.product}</TableCell>
                      <TableCell>{formatCurrency(r.ourPrice)}</TableCell>
                      <TableCell>{formatCurrency(r.marketPrice)}</TableCell>
                      <TableCell>
                        <span className={r.diffPct > 0 ? "text-rose-500" : "text-emerald-500"}>
                          {r.diffPct > 0 ? "+" : ""}
                          {r.diffPct.toFixed(1)}%
                        </span>
                      </TableCell>
                      <TableCell>
                        {r.rec.tone === "down" ? (
                          <Badge variant="destructive">Decrease</Badge>
                        ) : r.rec.tone === "up" ? (
                          <Badge variant="default">Increase</Badge>
                        ) : (
                          <Badge variant="secondary">Hold</Badge>
                        )}
                      </TableCell>
                      <TableCell className="font-medium">{formatCurrency(r.recommendedPrice)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <div className="mt-3 text-xs text-muted-foreground">
                In real usage, plug your SKU list + competitor/pricing feeds. This is a fast dummy page.
              </div>
            </CardContent>
          </Card>
        </CardContent>
      </Card>
    </div>
  );
}

