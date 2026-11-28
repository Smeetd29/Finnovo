"use client";

import { CreditCard, Landmark, Pencil, PiggyBank, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { ConfirmDialog, RecordDialog } from "@/components/app/form";
import { Empty, Loaded, Page, Panel, Stat, StatRow } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { useApi, useChange, useMoney } from "@/lib/hooks";
import type { Account } from "@/lib/types";
import { cn } from "@/lib/utils";

const KINDS = {
  checking: { label: "Checking", icon: Landmark },
  savings: { label: "Savings", icon: PiggyBank },
  credit: { label: "Credit card", icon: CreditCard },
};

export default function AccountsPage() {
  const money = useMoney();
  const accounts = useApi<Account[]>("accounts");
  const [editing, setEditing] = useState<Account | "new" | null>(null);
  const [removing, setRemoving] = useState<Account | null>(null);
  const existing = editing && editing !== "new" ? editing : null;

  const save = useChange(
    (v: Record<string, string>) => (existing ? api.patch(`accounts/${existing.id}`, v) : api.post("accounts", v)),
    { success: existing ? "Account updated" : "Account added", quiet: true, onDone: () => setEditing(null) },
  );
  const remove = useChange((id: number) => api.delete(`accounts/${id}`), {
    success: "Account deleted",
    onDone: () => setRemoving(null),
  });
  const edit = (target: Account | "new") => {
    save.reset();
    setEditing(target);
  };

  return (
    <Page
      title="Accounts"
      description="Balances are the opening balance plus every transaction since."
      actions={
        <Button onClick={() => edit("new")}>
          <Plus aria-hidden /> Add account
        </Button>
      }
    >
      <Loaded query={accounts}>
        {(rows) => {
          const owned = rows.filter((a) => a.balance > 0).reduce((s, a) => s + a.balance, 0);
          const owed = rows.filter((a) => a.balance < 0).reduce((s, a) => s - a.balance, 0);
          return rows.length ? (
            <div className="space-y-6">
              <StatRow>
                <Stat label="Net cash" value={money.exact(owned - owed)} />
                <Stat label="In your accounts" value={money.exact(owned)} />
                <Stat label="Owed" value={money.exact(owed)} />
              </StatRow>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {rows.map((a) => {
                  const { label, icon: Icon } = KINDS[a.kind];
                  return (
                    <Panel key={a.id} className="flex flex-col gap-5">
                      <div className="flex items-start gap-3">
                        <span className="grid size-10 shrink-0 place-items-center rounded-md bg-accent text-accent-foreground">
                          <Icon className="size-5" aria-hidden />
                        </span>
                        <div className="min-w-0 flex-1">
                          <h2 className="truncate font-semibold">{a.name}</h2>
                          <p className="truncate text-sm text-muted-foreground">
                            {[a.institution, label].filter(Boolean).join(" · ")}
                          </p>
                        </div>
                        <div className="-mr-2 -mt-1 flex">
                          <Button variant="ghost" size="icon" aria-label={`Edit ${a.name}`} onClick={() => edit(a)}>
                            <Pencil aria-hidden />
                          </Button>
                          <Button variant="ghost" size="icon" aria-label={`Delete ${a.name}`} onClick={() => setRemoving(a)}>
                            <Trash2 aria-hidden />
                          </Button>
                        </div>
                      </div>
                      <div className="flex items-end justify-between gap-3">
                        <p className={cn("text-2xl font-semibold tracking-tight", a.balance < 0 && "text-critical")}>
                          {money.exact(a.balance)}
                        </p>
                        <Link href={`/transactions?account=${a.id}`} className="text-sm font-medium text-primary hover:underline">
                          Transactions
                        </Link>
                      </div>
                    </Panel>
                  );
                })}
              </div>
            </div>
          ) : (
            <Empty title="No accounts yet" action={<Button onClick={() => edit("new")}>Add account</Button>}>
              Add the accounts you spend from and save into.
            </Empty>
          );
        }}
      </Loaded>

      <RecordDialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={existing ? `Edit ${existing.name}` : "Add account"}
        initial={
          existing
            ? { ...existing, opening_balance: String(existing.opening_balance) } as unknown as Record<string, string>
            : { kind: "checking", opening_balance: "0" }
        }
        fields={[
          { name: "name", label: "Name", placeholder: "Everyday Checking" },
          { name: "institution", label: "Bank", optional: true },
          { name: "kind", label: "Type", type: "select", half: true, options: Object.entries(KINDS).map(([value, k]) => ({ value, label: k.label })) },
          { name: "opening_balance", label: "Opening balance", type: "money", half: true, hint: "Before your first transaction here. Negative if owed." },
        ]}
        error={save.error}
        busy={save.isPending}
        onSubmit={({ name, institution = "", kind, opening_balance }) => save.mutate({ name, institution, kind, opening_balance })}
      />
      <ConfirmDialog
        open={removing !== null}
        title={`Delete ${removing?.name}?`}
        action="Delete account"
        busy={remove.isPending}
        onConfirm={() => remove.mutate(removing!.id)}
        onClose={() => setRemoving(null)}
      >
        This also deletes every transaction in it. You can&apos;t undo this.
      </ConfirmDialog>
    </Page>
  );
}
