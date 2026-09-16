"use client";

import { differenceInCalendarDays, parseISO } from "date-fns";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import { ConfirmDialog, type FieldSpec, RecordDialog } from "@/components/app/form";
import { Empty, Loaded, Meter, Page, Panel, Tag } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { day } from "@/lib/dates";
import { useApi, useChange, useMoney } from "@/lib/hooks";
import type { Goal } from "@/lib/types";

const FIELDS: FieldSpec[] = [
  { name: "title", label: "Goal" },
  { name: "description", label: "How you'll get there", optional: true },
  { name: "target_amount", label: "Target", type: "money", half: true },
  { name: "target_date", label: "Due", type: "date", half: true },
  { name: "current_amount", label: "Saved so far", type: "money" },
];

export default function GoalsPage() {
  const money = useMoney();
  const goals = useApi<Goal[]>("goals");
  const [editing, setEditing] = useState<Goal | "new" | null>(null);
  const [adding, setAdding] = useState<Goal | null>(null);
  const [removing, setRemoving] = useState<Goal | null>(null);
  const existing = editing && editing !== "new" ? editing : null;

  const save = useChange(
    (v: Record<string, string>) => (existing ? api.patch(`goals/${existing.id}`, v) : api.post("goals", v)),
    { success: "Goal saved", quiet: true, onDone: () => setEditing(null) },
  );
  const progress = useChange(
    (v: Record<string, string>) =>
      api.patch(`goals/${adding!.id}`, { current_amount: (adding!.current_amount + Number(v.amount)).toFixed(2) }),
    { success: "Progress updated", quiet: true, onDone: () => setAdding(null) },
  );
  const remove = useChange((id: number) => api.delete(`goals/${id}`), {
    success: "Goal deleted",
    onDone: () => setRemoving(null),
  });
  const edit = (target: Goal | "new") => {
    save.reset();
    setEditing(target);
  };

  return (
    <Page
      title="Goals"
      description="What you're saving toward, and the pace each one needs."
      actions={
        <Button onClick={() => edit("new")}>
          <Plus aria-hidden /> Add goal
        </Button>
      }
    >
      <Loaded query={goals}>
        {(rows) =>
          rows.length ? (
            <div className="grid gap-4 md:grid-cols-2">
              {[...rows]
                .sort((a, b) => Number(a.status === "achieved") - Number(b.status === "achieved"))
                .map((g) => {
                  const left = g.target_amount - g.current_amount;
                  const days = differenceInCalendarDays(parseISO(g.target_date), new Date());
                  return (
                    <Panel key={g.id} className="flex flex-col gap-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <h2 className="font-semibold">{g.title}</h2>
                          {g.description ? <p className="text-sm text-muted-foreground">{g.description}</p> : null}
                        </div>
                        {g.status === "achieved" ? (
                          <Tag tone="good">Achieved</Tag>
                        ) : g.status === "overdue" ? (
                          <Tag tone="critical">Overdue</Tag>
                        ) : (
                          <Tag tone={days <= 14 ? "warning" : "neutral"}>{days} days left</Tag>
                        )}
                      </div>
                      <div className="mt-auto space-y-2">
                        <div className="flex items-baseline justify-between text-sm">
                          <span>
                            <span className="text-xl font-semibold">{money.whole(g.current_amount)}</span>{" "}
                            <span className="text-muted-foreground">of {money.whole(g.target_amount)}</span>
                          </span>
                          <span className="font-medium tabular-nums">{Math.floor((g.current_amount / g.target_amount) * 100)}%</span>
                        </div>
                        <Meter value={g.current_amount} max={g.target_amount} label={`${g.title} progress`} tone="target" />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm text-muted-foreground">
                          {left <= 0
                            ? `Target date ${day(g.target_date, "MMM d, yyyy")}`
                            : days > 0
                              ? `${money.whole(days < 14 ? left / days : (left / days) * 7)} a ${days < 14 ? "day" : "week"} to finish by ${day(g.target_date)}`
                              : `${money.whole(left)} short`}
                        </p>
                        <div className="-mr-2 flex">
                          {left > 0 ? (
                            <Button variant="outline" size="sm" className="mr-1" onClick={() => (progress.reset(), setAdding(g))}>
                              Add money
                            </Button>
                          ) : null}
                          <Button variant="ghost" size="icon" aria-label={`Edit ${g.title}`} onClick={() => edit(g)}>
                            <Pencil aria-hidden />
                          </Button>
                          <Button variant="ghost" size="icon" aria-label={`Delete ${g.title}`} onClick={() => setRemoving(g)}>
                            <Trash2 aria-hidden />
                          </Button>
                        </div>
                      </div>
                    </Panel>
                  );
                })}
            </div>
          ) : (
            <Empty title="No goals yet" action={<Button onClick={() => edit("new")}>Add goal</Button>}>
              Set a target and a date, and see what it takes each week.
            </Empty>
          )
        }
      </Loaded>

      <RecordDialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={existing ? "Edit goal" : "Add goal"}
        fields={FIELDS}
        initial={
          existing
            ? Object.fromEntries(FIELDS.map((f) => [f.name, String(existing[f.name as keyof Goal])]))
            : { current_amount: "0" }
        }
        error={save.error}
        busy={save.isPending}
        onSubmit={save.mutate}
      />
      <RecordDialog
        open={adding !== null}
        onClose={() => setAdding(null)}
        title={`Add to “${adding?.title ?? ""}”`}
        description="Tracks progress only. It doesn't move money between accounts."
        submitLabel="Add"
        fields={[{ name: "amount", label: "Amount", type: "money" }]}
        initial={{ amount: "" }}
        error={progress.error}
        busy={progress.isPending}
        onSubmit={progress.mutate}
      />
      <ConfirmDialog
        open={removing !== null}
        title="Delete this goal?"
        action="Delete goal"
        busy={remove.isPending}
        onConfirm={() => remove.mutate(removing!.id)}
        onClose={() => setRemoving(null)}
      >
        “{removing?.title}” and its progress will be removed.
      </ConfirmDialog>
    </Page>
  );
}
