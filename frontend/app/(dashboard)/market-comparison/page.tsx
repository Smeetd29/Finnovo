"use client";

import { ArrowDown, ArrowUp, Equal, Plus } from "lucide-react";

import { Empty, Loaded, Page, Panel, Tag } from "@/components/app/page";
import { useProductEditor } from "@/components/app/products";
import { Legend } from "@/components/charts/charts";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { useApi, useChange, useMoney } from "@/lib/hooks";
import type { Product } from "@/lib/types";

const ACTION = {
  lower: { label: "Lower", icon: ArrowDown, tone: "warning" },
  raise: { label: "Raise", icon: ArrowUp, tone: "info" },
  hold: { label: "Hold", icon: Equal, tone: "neutral" },
} as const;

export default function PricingPage() {
  const money = useMoney();
  const products = useApi<Product[]>("products");
  const editor = useProductEditor();
  const apply = useChange((p: Product) => api.patch(`products/${p.id}`, { price: p.suggested_price }), {
    success: "Price updated",
  });

  return (
    <Page
      title="Pricing"
      description="Your price against your cost and the market. Suggestions move at most 12% at a time and always keep a margin."
      actions={
        <Button onClick={() => editor.edit("new")}>
          <Plus aria-hidden /> Add product
        </Button>
      }
    >
      <Loaded query={products}>
        {(rows) =>
          rows.length ? (
            <div className="space-y-6">
              <Panel title="Where each price sits">
                <PriceRuler rows={rows} />
              </Panel>
              <Panel title="Suggested changes">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-0">Product</TableHead>
                      <TableHead className="text-right">Your price</TableHead>
                      <TableHead className="text-right">Market</TableHead>
                      <TableHead className="text-right">Difference</TableHead>
                      <TableHead className="text-right">Margin</TableHead>
                      <TableHead>Suggestion</TableHead>
                      <TableHead className="w-0 pr-0">
                        <span className="sr-only">Actions</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((p) => {
                      const { label, icon: Icon, tone } = ACTION[p.action];
                      return (
                        <TableRow key={p.id}>
                          <TableCell className="min-w-40 pl-0">
                            <p className="font-medium">{p.name}</p>
                            <p className="text-xs text-muted-foreground">{p.sku}</p>
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{money.exact(p.price)}</TableCell>
                          <TableCell className="text-right tabular-nums">{money.exact(p.market_price)}</TableCell>
                          <TableCell className="text-right tabular-nums">
                            {p.market_gap_pct > 0 ? "+" : ""}
                            {p.market_gap_pct.toFixed(1)}%
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{p.margin_pct.toFixed(1)}%</TableCell>
                          <TableCell className="whitespace-nowrap">
                            <Tag tone={tone}>
                              <Icon className="size-3" aria-hidden /> {label}
                              {p.action === "hold" ? "" : ` to ${money.exact(p.suggested_price)}`}
                            </Tag>
                          </TableCell>
                          <TableCell className="whitespace-nowrap pr-0 text-right">
                            {p.action === "hold" ? null : (
                              <Button size="sm" variant="outline" disabled={apply.isPending} onClick={() => apply.mutate(p)}>
                                Apply
                              </Button>
                            )}
                            <Button size="sm" variant="ghost" onClick={() => editor.edit(p)}>
                              Edit
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </Panel>
            </div>
          ) : (
            <Empty title="No products yet" action={<Button onClick={() => editor.edit("new")}>Add product</Button>}>
              Add what you sell with its cost and the going market price.
            </Empty>
          )
        }
      </Loaded>
      {editor.dialog}
    </Page>
  );
}

/** Cost, market and your price on one line per product, on a shared scale. */
function PriceRuler({ rows }: { rows: Product[] }) {
  const money = useMoney();
  const max = Math.max(...rows.flatMap((p) => [p.price, p.market_price, p.unit_cost])) * 1.06;
  const at = (n: number) => `${(n / max) * 100}%`;
  return (
    <div className="space-y-4">
      <Legend
        items={[
          { label: "Your price", color: "var(--series-1)" },
          { label: "Market price", color: "var(--series-2)" },
          { label: "Unit cost", color: "var(--axis)" },
        ]}
      />
      <ul className="space-y-4">
        {rows.map((p) => (
          <li key={p.id} className="grid items-center gap-x-6 gap-y-1.5 sm:grid-cols-[11rem_1fr]">
            <span className="truncate text-sm">{p.name}</span>
            <div
              className="relative h-6"
              role="img"
              aria-label={`Cost ${money.exact(p.unit_cost)}, market ${money.exact(p.market_price)}, your price ${money.exact(p.price)}`}
              title={`Cost ${money.exact(p.unit_cost)} · Market ${money.exact(p.market_price)} · Yours ${money.exact(p.price)}`}
            >
              <span className="absolute inset-x-0 top-1/2 h-px bg-[var(--grid)]" />
              <span
                className="absolute top-1/2 h-1 -translate-y-1/2 rounded-full bg-[var(--series-soft)]"
                style={{ left: at(Math.min(p.unit_cost, p.price)), width: at(Math.abs(p.price - p.unit_cost)) }}
              />
              <span className="absolute top-1/2 h-3 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--axis)]" style={{ left: at(p.unit_cost) }} />
              <span className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[2px] bg-[var(--series-2)] ring-2 ring-card" style={{ left: at(p.market_price) }} />
              <span className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--series-1)] ring-2 ring-card" style={{ left: at(p.price) }} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
