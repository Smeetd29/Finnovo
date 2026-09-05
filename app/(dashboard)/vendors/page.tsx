"use client";

import { useMemo, useState } from "react";
import { MapPin, Truck } from "lucide-react";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { formatCurrency } from "@/lib/utils";

type VendorRow = {
  id: string;
  name: string;
  distanceKm: number;
  // Vendor list price (before any offer/discount).
  price: number;
  // Discount percentage applied to `price`.
  offerPct: number;
  deliveryDays: number;
  rating: number; // 1-5
  notes: string;
};

type Product = { id: string; name: string; ourPrice: number };

const PRODUCTS: Product[] = [
  { id: "p1", name: "Product A", ourPrice: 520 },
  { id: "p2", name: "Product B", ourPrice: 310 },
  { id: "p3", name: "Product C", ourPrice: 210 },
  { id: "p4", name: "Product D", ourPrice: 150 },
];

const VENDORS_BY_PRODUCT: Record<string, VendorRow[]> = {
  p1: [
    {
      id: "v1",
      name: "Acme Wholesale",
      distanceKm: 3.2,
      price: 485,
      offerPct: 0,
      deliveryDays: 1,
      rating: 4.5,
      notes: "Same-day delivery in city",
    },
    {
      id: "v2",
      name: "Metro Traders",
      distanceKm: 6.8,
      price: 472,
      offerPct: 3,
      deliveryDays: 2,
      rating: 4.2,
      notes: "Cheapest, min order applies",
    },
    {
      id: "v3",
      name: "Prime Supplies",
      distanceKm: 11.4,
      price: 499,
      offerPct: 6,
      deliveryDays: 1,
      rating: 4.7,
      notes: "Best quality, slightly higher price",
    },
  ],
  p2: [
    {
      id: "v4",
      name: "BlueMart Distributors",
      distanceKm: 4.1,
      price: 320,
      offerPct: 2,
      deliveryDays: 1,
      rating: 4.3,
      notes: "Fast restocks",
    },
    {
      id: "v5",
      name: "Budget Bazaar",
      distanceKm: 9.5,
      price: 305,
      offerPct: 1,
      deliveryDays: 3,
      rating: 4.0,
      notes: "Good for bulk orders",
    },
  ],
  p3: [
    {
      id: "v6",
      name: "Prime Supplies",
      distanceKm: 5.9,
      price: 198,
      offerPct: 4,
      deliveryDays: 2,
      rating: 4.6,
      notes: "Stable supply",
    },
    {
      id: "v7",
      name: "Local Hub Vendors",
      distanceKm: 2.6,
      price: 205,
      offerPct: 0,
      deliveryDays: 1,
      rating: 4.1,
      notes: "Nearest option",
    },
  ],
  p4: [
    {
      id: "v8",
      name: "Seasonal Traders",
      distanceKm: 7.9,
      price: 160,
      offerPct: 5,
      deliveryDays: 4,
      rating: 3.9,
      notes: "Seasonal availability",
    },
    {
      id: "v9",
      name: "Metro Traders",
      distanceKm: 6.8,
      price: 155,
      offerPct: 3,
      deliveryDays: 3,
      rating: 4.2,
      notes: "Better pricing for bundles",
    },
  ],
};

function offeredPriceFrom(listPrice: number, offerPct: number) {
  const pct = Number.isFinite(offerPct) ? offerPct : 0;
  // E.g. 10% off => 1 - 0.10
  return Math.max(0, Math.round(listPrice * (1 - pct / 100)));
}

export default function VendorsPage() {
  const [productId, setProductId] = useState<string>(PRODUCTS[0]!.id);
  const selected = PRODUCTS.find((p) => p.id === productId)!;

  type VendorWithOffer = VendorRow & { offeredPrice: number };
  const vendors = useMemo(() => {
    const list = (VENDORS_BY_PRODUCT[productId] ?? []).map(
      (v) =>
        ({
          ...v,
          offeredPrice: offeredPriceFrom(v.price, v.offerPct),
        }) satisfies VendorWithOffer,
    );
    return list.slice().sort((a, b) => a.offeredPrice - b.offeredPrice);
  }, [productId]);

  const best = vendors[0];
  const diff = best ? selected.ourPrice - best.offeredPrice : 0;

  const recommendation = useMemo(() => {
    if (!best) return "No vendor data.";
    if (diff > 10) {
      return `Your current price is higher than the best nearby offer. Consider decreasing price or negotiating better supplier offers.`;
    }
    if (diff < -10) {
      return `You are priced lower than the best nearby offer. Consider raising price slightly or reinvesting in marketing (keep margins in mind).`;
    }
    return "Your pricing is near-market. Hold price and focus on availability + delivery reliability.";
  }, [best, diff]);

  return (
    <div className="max-w-screen-2xl mx-auto w-full pb-10 pt-6 space-y-6">
      <Card className="border-none drop-shadow-sm">
        <CardHeader className="gap-y-2 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-1">
            <CardTitle className="text-xl">Nearest vendors & retailers</CardTitle>
            <div className="text-sm text-muted-foreground">
              Pick a product and compare nearby vendor/retailer offers (dummy data).
            </div>
          </div>
          <div className="w-full lg:w-[280px]">
            <Select value={productId} onValueChange={setProductId}>
              <SelectTrigger>
                <SelectValue placeholder="Select product" />
              </SelectTrigger>
              <SelectContent>
                {PRODUCTS.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="flex flex-wrap gap-2 items-center">
            <Badge variant="secondary">Our price: {formatCurrency(selected.ourPrice)}</Badge>
            {best ? (
              <>
                <Badge variant="outline">
                  Best vendor: {best.name} ({best.offerPct > 0 ? `${best.offerPct}% off` : "no offer"})
                </Badge>
                <Badge variant={diff > 0 ? "destructive" : "default"}>
                  Δ {formatCurrency(Math.abs(diff))} {diff > 0 ? "higher" : "lower"}
                </Badge>
              </>
            ) : null}
          </div>

          <div className="rounded-md border bg-slate-50 dark:bg-slate-900/30 p-3 text-sm text-muted-foreground">
            {recommendation}
          </div>

          <Table>
            <TableHead>
              <TableRow>
                <TableCell>Vendor</TableCell>
                <TableCell>Distance</TableCell>
                <TableCell>Offer</TableCell>
                <TableCell>Price (after offer)</TableCell>
                <TableCell>Delivery</TableCell>
                <TableCell>Rating</TableCell>
                <TableCell>Notes</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {vendors.map((v) => (
                <TableRow key={v.id}>
                  <TableCell className="font-medium">{v.name}</TableCell>
                  <TableCell>
                    <span className="inline-flex items-center gap-1 text-muted-foreground">
                      <MapPin className="size-4" />
                      {v.distanceKm.toFixed(1)} km
                    </span>
                  </TableCell>
                  <TableCell>{v.offerPct > 0 ? `${v.offerPct}% off` : "No offer"}</TableCell>
                  <TableCell>{formatCurrency(v.offeredPrice)}</TableCell>
                  <TableCell>
                    <span className="inline-flex items-center gap-1 text-muted-foreground">
                      <Truck className="size-4" />
                      {v.deliveryDays}d
                    </span>
                  </TableCell>
                  <TableCell>{v.rating.toFixed(1)}/5</TableCell>
                  <TableCell className="text-muted-foreground">{v.notes}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          <div className="text-xs text-muted-foreground">
            Later you can plug in real vendor catalogs + your store location to compute nearest vendors.
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

