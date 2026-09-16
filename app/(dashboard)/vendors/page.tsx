"use client";

import { MapPin, Plus, Star, Trash2, Truck } from "lucide-react";
import { useState } from "react";

import { ConfirmDialog, RecordDialog } from "@/components/app/form";
import { Empty, Loaded, Page, Panel, Tag } from "@/components/app/page";
import { useProductEditor } from "@/components/app/products";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { useApi, useChange, useMoney } from "@/lib/hooks";
import type { Offer, Product } from "@/lib/types";
import { cn } from "@/lib/utils";

export default function VendorsPage() {
  const products = useApi<Product[]>("products");
  const editor = useProductEditor();
  const [picked, setPicked] = useState<number | null>(null);
  const [removing, setRemoving] = useState<Product | null>(null);
  const remove = useChange((id: number) => api.delete(`products/${id}`), {
    success: "Product deleted",
    onDone: () => setRemoving(null),
  });

  return (
    <Page
      title="Stock & vendors"
      description="What's running low, and the best offer for restocking it."
      actions={
        <Button onClick={() => editor.edit("new")}>
          <Plus aria-hidden /> Add product
        </Button>
      }
    >
      <Loaded query={products}>
        {(rows) => {
          const urgent = [...rows].sort((a, b) => (a.days_of_stock ?? Infinity) - (b.days_of_stock ?? Infinity));
          const selected = rows.find((p) => p.id === picked) ?? urgent[0];
          return selected ? (
            <div className="grid items-start gap-6 xl:grid-cols-[minmax(20rem,1fr)_minmax(0,1.9fr)]">
              <Panel title="Stock on hand" className="p-0 pt-5 [&>div:first-child]:px-5">
                <ul>
                  {urgent.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        aria-pressed={p.id === selected.id}
                        onClick={() => setPicked(p.id)}
                        className={cn(
                          "flex w-full items-center justify-between gap-3 border-t px-5 py-3.5 text-left text-sm transition-colors",
                          p.id === selected.id ? "bg-accent" : "hover:bg-muted",
                        )}
                      >
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{p.name}</span>
                          <span className="text-muted-foreground">
                            {p.stock.toLocaleString()} units
                            {p.days_of_stock === null ? "" : `, about ${Math.round(p.days_of_stock)} days`}
                          </span>
                        </span>
                        {p.needs_reorder ? <Tag tone="warning">Reorder</Tag> : <Tag>OK</Tag>}
                      </button>
                    </li>
                  ))}
                </ul>
              </Panel>
              <Offers product={selected} onEdit={() => editor.edit(selected)} onDelete={() => setRemoving(selected)} />
            </div>
          ) : (
            <Empty title="No products yet" action={<Button onClick={() => editor.edit("new")}>Add product</Button>}>
              Add a product with its stock and daily sales to get reorder advice.
            </Empty>
          );
        }}
      </Loaded>
      {editor.dialog}
      <ConfirmDialog
        open={removing !== null}
        title={`Delete ${removing?.name}?`}
        action="Delete product"
        busy={remove.isPending}
        onConfirm={() => remove.mutate(removing!.id)}
        onClose={() => setRemoving(null)}
      >
        Its vendor offers are deleted too.
      </ConfirmDialog>
    </Page>
  );
}

function Offers({ product: p, onEdit, onDelete }: { product: Product; onEdit: () => void; onDelete: () => void }) {
  const money = useMoney();
  const [adding, setAdding] = useState(false);
  const add = useChange((v: Record<string, string>) => api.post("vendor-offers", { ...v, product: p.id }), {
    success: "Offer added",
    quiet: true,
    onDone: () => setAdding(false),
  });
  const remove = useChange((id: number) => api.delete(`vendor-offers/${id}`), { success: "Offer removed" });
  const best: Offer | undefined = p.offers[0];
  const saving = p.best_offer_saving ?? 0;

  return (
    <Panel
      title={p.name}
      description={`Reorder at ${p.reorder_point} units: ${p.lead_time_days} days for delivery plus a week of safety stock.`}
      actions={
        <div className="flex gap-1">
          <Button size="sm" variant="ghost" onClick={onEdit}>
            Edit
          </Button>
          <Button size="sm" variant="ghost" onClick={onDelete}>
            Delete
          </Button>
          <Button size="sm" variant="outline" onClick={() => (add.reset(), setAdding(true))}>
            <Plus aria-hidden /> Add offer
          </Button>
        </div>
      }
    >
      {best ? (
        <>
          <p className="mb-4 rounded-md bg-accent px-4 py-3 text-sm text-accent-foreground">
            {p.needs_reorder ? `Order about ${p.reorder_quantity} units, a month's sales. ` : "Stock is fine for now. "}
            <span className="font-medium">{best.vendor}</span> is cheapest at {money.exact(best.net_price)} a unit
            {saving > 0
              ? `, ${money.exact(saving)} below what you pay now.`
              : saving < 0
                ? `, ${money.exact(-saving)} above what you pay now.`
                : ", the same as you pay now."}
          </p>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-0">Vendor</TableHead>
                <TableHead className="text-right">List price</TableHead>
                <TableHead className="text-right">Discount</TableHead>
                <TableHead className="text-right">You pay</TableHead>
                <TableHead>Delivery</TableHead>
                <TableHead>Rating</TableHead>
                <TableHead className="w-0 pr-0">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {p.offers.map((o) => (
                <TableRow key={o.id}>
                  <TableCell className="min-w-44 pl-0">
                    <p className="font-medium">{o.vendor}</p>
                    <p className="text-xs text-muted-foreground">{o.notes}</p>
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">{money.exact(o.list_price)}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">{o.discount_pct ? `${o.discount_pct}%` : "None"}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{money.exact(o.net_price)}</TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">
                    <span className="flex items-center gap-1.5">
                      <Truck className="size-3.5" aria-hidden /> {o.delivery_days} {o.delivery_days === 1 ? "day" : "days"}
                    </span>
                    <span className="flex items-center gap-1.5 text-xs">
                      <MapPin className="size-3.5" aria-hidden /> {o.distance_km} km
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap tabular-nums">
                    <span className="flex items-center gap-1">
                      <Star className="size-3.5 text-muted-foreground" aria-hidden /> {o.rating.toFixed(1)}
                    </span>
                  </TableCell>
                  <TableCell className="pr-0">
                    <Button size="icon" variant="ghost" aria-label={`Remove offer from ${o.vendor}`} disabled={remove.isPending} onClick={() => remove.mutate(o.id)}>
                      <Trash2 aria-hidden />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      ) : (
        <Empty title="No vendor offers">Add offers from vendors to compare what you&apos;d pay.</Empty>
      )}
      <RecordDialog
        open={adding}
        onClose={() => setAdding(false)}
        title={`Add an offer for ${p.name}`}
        submitLabel="Add offer"
        initial={{ discount_pct: "0", delivery_days: "1", distance_km: "0", rating: "0" }}
        fields={[
          { name: "vendor", label: "Vendor" },
          { name: "list_price", label: "List price", type: "money", half: true },
          { name: "discount_pct", label: "Discount %", type: "number", half: true },
          { name: "delivery_days", label: "Delivery days", type: "number", half: true },
          { name: "distance_km", label: "Distance (km)", type: "number", half: true },
          { name: "rating", label: "Rating out of 5", type: "number", half: true },
          { name: "notes", label: "Notes", optional: true },
        ]}
        error={add.error}
        busy={add.isPending}
        onSubmit={add.mutate}
      />
    </Panel>
  );
}
