"use client";

import { useState } from "react";

import { type FieldSpec, RecordDialog } from "@/components/app/form";
import { api } from "@/lib/api";
import { useChange } from "@/lib/hooks";
import type { Product } from "@/lib/types";

const FIELDS: FieldSpec[] = [
  { name: "name", label: "Product" },
  { name: "sku", label: "SKU", optional: true },
  { name: "price", label: "Your price", type: "money", half: true },
  { name: "unit_cost", label: "Unit cost", type: "money", half: true },
  { name: "market_price", label: "Market price", type: "money", half: true },
  { name: "stock", label: "In stock", type: "number", half: true },
  { name: "daily_sales", label: "Sold per day", type: "number", half: true },
  { name: "lead_time_days", label: "Delivery days", type: "number", half: true },
];

/** Shared add/edit dialog for the pricing and stock pages. */
export function useProductEditor() {
  const [target, setTarget] = useState<Product | "new" | null>(null);
  const existing = target && target !== "new" ? target : null;
  const save = useChange(
    (v: Record<string, string>) => (existing ? api.patch(`products/${existing.id}`, v) : api.post("products", v)),
    { success: "Product saved", quiet: true, onDone: () => setTarget(null) },
  );
  return {
    edit: (next: Product | "new") => {
      save.reset();
      setTarget(next);
    },
    dialog: (
      <RecordDialog
        open={target !== null}
        onClose={() => setTarget(null)}
        title={existing ? `Edit ${existing.name}` : "Add product"}
        fields={FIELDS}
        initial={
          existing
            ? Object.fromEntries(FIELDS.map((f) => [f.name, String(existing[f.name as keyof Product])]))
            : { stock: "0", daily_sales: "0", lead_time_days: "7" }
        }
        error={save.error}
        busy={save.isPending}
        onSubmit={save.mutate}
      />
    ),
  };
}
