"use client";

import { addMonths, format, parseISO } from "date-fns";
import { ChevronLeft, ChevronRight, Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { ConfirmDialog, RecordDialog } from "@/components/app/form";
import { Delta, Empty, Loaded, Meter, Page, Panel, Stat, StatRow, Tag } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { useApi, useChange, useMoney } from "@/lib/hooks";
import type { Budgets } from "@/lib/types";

type Row = Budgets["categories"][number];

export default function BudgetsPage() {
  const money = useMoney();
  const [month, setMonth] = useState(() => format(new Date(), "yyyy-MM"));
  const budgets = useApi<Budgets>(`budgets?month=${month}`);
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [removing, setRemoving] = useState<Row | null>(null);
  const existing = editing && editing !== "new" ? editing : null;
  const current = month === format(new Date(), "yyyy-MM");
  const move = (by: number) => setMonth(format(addMonths(parseISO(`${month}-01`), by), "yyyy-MM"));

  const save = useChange(
    (v: Record<string, string>) =>
      existing ? api.patch(`categories/${existing.id}`, v) : api.post("categories", v),
    { success: "Budget saved", quiet: true, onDone: () => setEditing(null) },
  );
  const remove = useChange((id: number) => api.delete(`categories/${id}`), {
    success: "Category deleted",
    onDone: () => setRemoving(null),
  });
  const edit = (target: Row | "new") => {
    save.reset();
    setEditing(target);
  };

  return (
    <Page
      title="Budgets"
      description="Monthly limits for each category, and who the money went to."
      actions={
        <>
          <div className="flex items-center rounded-md border bg-card">
            <Button variant="ghost" size="icon" aria-label="Previous month" onClick={() => move(-1)}>
              <ChevronLeft aria-hidden />
            </Button>
            <span className="w-32 text-center text-sm font-medium" aria-live="polite">
              {format(parseISO(`${month}-01`), "MMMM yyyy")}
            </span>
            <Button variant="ghost" size="icon" aria-label="Next month" disabled={current} onClick={() => move(1)}>
              <ChevronRight aria-hidden />
            </Button>
          </div>
          <Button onClick={() => edit("new")}>
            <Plus aria-hidden /> Add category
          </Button>
        </>
      }
    >
      <Loaded query={budgets} skeleton="h-[30rem]">
        {(b) => {
          // Income and other unbudgeted, unspent categories need no meter.
          const tracked = b.categories.filter((c) => c.budget > 0 || c.spent > 0);
          const idle = b.categories.filter((c) => !(c.budget > 0 || c.spent > 0));
          return (
            <div className="space-y-6">
              <StatRow>
                <Stat label="Spent" value={money.exact(b.spent)}>
                  {b.uncategorized > 0 ? (
                    <Link href="/transactions?category=none" className="text-xs font-medium text-primary hover:underline">
                      {money.exact(b.uncategorized)} uncategorized
                    </Link>
                  ) : null}
                </Stat>
                <Stat label="Budgeted" value={money.exact(b.budget)} />
                <Stat label={b.budget >= b.spent ? "Left to spend" : "Over budget"} value={money.exact(Math.abs(b.budget - b.spent))}>
                  <p className="text-xs text-muted-foreground">{b.elapsed_pct}% of the month gone</p>
                </Stat>
              </StatRow>
              {tracked.length ? (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {tracked.map((c) => (
                    <Panel key={c.id} className="space-y-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 space-y-0.5">
                          <h2 className="truncate font-semibold">{c.name}</h2>
                          <Delta value={c.change_pct} goodWhen="down" suffix={current ? "vs same days last month" : "vs month before"} />
                        </div>
                        <div className="-mr-2 -mt-1 flex">
                          <Button variant="ghost" size="icon" aria-label={`Edit ${c.name}`} onClick={() => edit(c)}>
                            <Pencil aria-hidden />
                          </Button>
                          <Button variant="ghost" size="icon" aria-label={`Delete ${c.name}`} onClick={() => setRemoving(c)}>
                            <Trash2 aria-hidden />
                          </Button>
                        </div>
                      </div>
                      <div className="space-y-2">
                        <div className="flex items-baseline justify-between gap-2 text-sm">
                          <span>
                            <span className="text-lg font-semibold">{money.whole(c.spent)}</span>{" "}
                            <span className="text-muted-foreground">
                              {c.budget > 0 ? `of ${money.whole(c.budget)}` : "no budget set"}
                            </span>
                          </span>
                          {c.budget > 0 && c.spent > c.budget ? (
                            <Tag tone="critical">{money.whole(c.spent - c.budget)} over</Tag>
                          ) : c.budget > 0 ? (
                            <span className="text-muted-foreground">{money.whole(c.budget - c.spent)} left</span>
                          ) : null}
                        </div>
                        {c.budget > 0 ? (
                          <Meter value={c.spent} max={c.budget} label={`${c.name} budget used`} marker={b.elapsed_pct} />
                        ) : null}
                      </div>
                      {c.top_payees.length ? (
                        <ul className="space-y-1 text-sm">
                          {c.top_payees.map((p) => (
                            <li key={p.name} className="flex justify-between gap-3 text-muted-foreground">
                              <span className="truncate">{p.name}</span>
                              <span className="tabular-nums">{money.whole(p.value)}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-sm text-muted-foreground">Nothing spent yet.</p>
                      )}
                    </Panel>
                  ))}
                </div>
              ) : (
                <Empty title="No budgets yet" action={<Button onClick={() => edit("new")}>Add category</Button>}>
                  Add a category and a monthly limit to track it here.
                </Empty>
              )}
              {idle.length ? (
                <p className="text-sm text-muted-foreground">
                  No budget or spending this month:{" "}
                  {idle.map((c, i) => (
                    <span key={c.id}>
                      {i ? ", " : ""}
                      <button type="button" className="font-medium text-foreground hover:underline" onClick={() => edit(c)}>
                        {c.name}
                      </button>
                    </span>
                  ))}
                </p>
              ) : null}
            </div>
          );
        }}
      </Loaded>

      <RecordDialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={existing ? `Edit ${existing.name}` : "Add category"}
        initial={existing ? { name: existing.name, monthly_budget: String(existing.budget) } : { monthly_budget: "" }}
        fields={[
          { name: "name", label: "Name" },
          { name: "monthly_budget", label: "Monthly budget", type: "money", hint: "Use 0 for no limit." },
        ]}
        error={save.error}
        busy={save.isPending}
        onSubmit={save.mutate}
      />
      <ConfirmDialog
        open={removing !== null}
        title={`Delete ${removing?.name}?`}
        action="Delete category"
        busy={remove.isPending}
        onConfirm={() => remove.mutate(removing!.id)}
        onClose={() => setRemoving(null)}
      >
        Its transactions stay, but become uncategorized.
      </ConfirmDialog>
    </Page>
  );
}
