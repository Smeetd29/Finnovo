"use client";

import { ChevronLeft, ChevronRight, Download, Paperclip, Pencil, Plus, Search, Trash2, Upload } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useDeferredValue, useEffect, useState } from "react";

import { Choice, ConfirmDialog, type Option } from "@/components/app/form";
import { Empty, Loaded, Page, Panel, Tag } from "@/components/app/page";
import { ImportDialog } from "@/components/app/import-dialog";
import { TransactionDialog } from "@/components/transactions/transaction-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, query } from "@/lib/api";
import { day } from "@/lib/dates";
import { useApi, useChange, useMoney } from "@/lib/hooks";
import type { Account, Category, Transaction, TransactionPage } from "@/lib/types";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 25;

export default function TransactionsRoute() {
  return (
    <Suspense>
      <Transactions />
    </Suspense>
  );
}

function Transactions() {
  const money = useMoney();
  const linked = useSearchParams();
  const [filters, setFilters] = useState({
    q: "",
    account: linked.get("account") ?? "all",
    category: linked.get("category") ?? "all",
    kind: "all",
    start: "",
    end: "",
  });
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [editing, setEditing] = useState<Transaction | "new" | null>(null);
  const [importing, setImporting] = useState(false);
  const [removing, setRemoving] = useState<number[] | null>(null);
  const [receipt, setReceipt] = useState<Transaction | null>(null);

  const accounts = useApi<Account[]>("accounts");
  const categories = useApi<Category[]>("categories");
  const q = useDeferredValue(filters.q.trim());
  const active = Object.fromEntries(
    Object.entries({ ...filters, q }).filter(([, v]) => v && v !== "all"),
  );
  const rows = useApi<TransactionPage>(`transactions${query({ ...active, page, page_size: PAGE_SIZE })}`);

  const set = (change: Partial<typeof filters>) => {
    setFilters((f) => ({ ...f, ...change }));
    setPage(1);
    setSelected(new Set());
  };

  // Deleting the last rows of the last page leaves it empty; step back.
  useEffect(() => {
    if (rows.isError && page > 1) setPage((p) => p - 1);
  }, [rows.isError, page]);

  const remove = useChange((ids: number[]) => api.post<{ deleted: number }>("transactions/bulk-delete", { ids }), {
    success: ({ deleted }) => `${deleted} ${deleted === 1 ? "transaction" : "transactions"} deleted`,
    onDone: () => {
      setRemoving(null);
      setSelected(new Set());
    },
  });

  const accountOptions = named(accounts.data);
  const noAccounts = accounts.data?.length === 0;
  const ready = Boolean(accounts.data?.length && categories.data);

  return (
    <Page
      title="Transactions"
      actions={
        <>
          <Button variant="outline" asChild>
            <a href={`/api/transactions/export${query(active)}`} download>
              <Download aria-hidden /> Export
            </a>
          </Button>
          <Button variant="outline" disabled={!ready} onClick={() => setImporting(true)}>
            <Upload aria-hidden /> Import CSV
          </Button>
          <Button disabled={!ready} onClick={() => setEditing("new")}>
            <Plus aria-hidden /> Add transaction
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            type="search"
            aria-label="Search payee or notes"
            placeholder="Search payee or notes"
            className="bg-card pl-9"
            value={filters.q}
            onChange={(e) => set({ q: e.target.value })}
          />
        </div>
        <Choice aria-label="Account" className="w-44" value={filters.account} onChange={(account) => set({ account })} options={[{ value: "all", label: "All accounts" }, ...accountOptions]} />
        <Choice
          aria-label="Category"
          className="w-44"
          value={filters.category}
          onChange={(category) => set({ category })}
          options={[{ value: "all", label: "All categories" }, { value: "none", label: "Uncategorized" }, ...named(categories.data)]}
        />
        <Choice
          aria-label="Direction"
          className="w-36"
          value={filters.kind}
          onChange={(kind) => set({ kind })}
          options={[
            { value: "all", label: "In and out" },
            { value: "in", label: "Money in" },
            { value: "out", label: "Money out" },
          ]}
        />
        <Input type="date" aria-label="From date" className="w-auto bg-card" value={filters.start} onChange={(e) => set({ start: e.target.value })} />
        <Input type="date" aria-label="To date" className="w-auto bg-card" value={filters.end} onChange={(e) => set({ end: e.target.value })} />
        {Object.keys(active).length ? (
          <Button variant="ghost" size="sm" onClick={() => set({ q: "", account: "all", category: "all", kind: "all", start: "", end: "" })}>
            Clear
          </Button>
        ) : null}
      </div>

      <Loaded query={rows} skeleton="h-[36rem]">
        {(data) => {
          if (!data.count) {
            return (
              <Empty
                title={Object.keys(active).length ? "No matching transactions" : "No transactions yet"}
                action={noAccounts || Object.keys(active).length ? null : <Button onClick={() => setEditing("new")}>Add transaction</Button>}
              >
                {noAccounts ? "Add an account first, then record what goes in and out of it." : Object.keys(active).length ? "Try fewer filters." : "Add one by hand or import a CSV from your bank."}
              </Empty>
            );
          }
          const pages = Math.ceil(data.count / PAGE_SIZE);
          const all = data.results.every((t) => selected.has(t.id));
          return (
            <Panel className="p-0">
              <div className="flex min-h-14 flex-wrap items-center justify-between gap-3 border-b px-4 py-2 text-sm">
                {selected.size ? (
                  <>
                    <span className="font-medium">{selected.size} selected</span>
                    <Button variant="outline" size="sm" onClick={() => setRemoving([...selected])}>
                      <Trash2 aria-hidden /> Delete
                    </Button>
                  </>
                ) : (
                  <p className="text-muted-foreground">
                    {data.count.toLocaleString()} transactions ·{" "}
                    <span className="font-medium tabular-nums text-foreground">{money.exact(data.money_in)}</span> in ·{" "}
                    <span className="font-medium tabular-nums text-foreground">{money.exact(data.money_out)}</span> out
                  </p>
                )}
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10 pl-4">
                      <Checkbox
                        aria-label="Select all on this page"
                        checked={all}
                        onCheckedChange={(on) => setSelected(on === true ? new Set(data.results.map((t) => t.id)) : new Set())}
                      />
                    </TableHead>
                    <TableHead className="hidden md:table-cell">Date</TableHead>
                    <TableHead>Payee</TableHead>
                    <TableHead className="hidden md:table-cell">Category</TableHead>
                    <TableHead className="hidden md:table-cell">Account</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead className="w-0 pr-4">
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.results.map((t) => (
                    <TableRow key={t.id} data-state={selected.has(t.id) ? "selected" : undefined}>
                      <TableCell className="pl-4">
                        <Checkbox
                          aria-label={`Select ${t.payee}, ${day(t.date)}`}
                          checked={selected.has(t.id)}
                          onCheckedChange={(on) =>
                            setSelected((s) => {
                              const next = new Set(s);
                              if (on === true) next.add(t.id);
                              else next.delete(t.id);
                              return next;
                            })
                          }
                        />
                      </TableCell>
                      <TableCell className="hidden whitespace-nowrap text-muted-foreground md:table-cell">{day(t.date, "MMM d, yyyy")}</TableCell>
                      <TableCell>
                        <p className="font-medium">{t.payee}</p>
                        <p className="text-xs text-muted-foreground md:hidden">
                          {day(t.date)} · {t.is_transfer ? "Transfer" : (t.category_name ?? "Uncategorized")}
                        </p>
                        {t.notes ? <p className="text-xs text-muted-foreground">{t.notes}</p> : null}
                      </TableCell>
                      <TableCell className="hidden md:table-cell">
                        {t.is_transfer ? <Tag tone="info">Transfer</Tag> : t.category_name ? <Tag>{t.category_name}</Tag> : <span className="text-muted-foreground">None</span>}
                      </TableCell>
                      <TableCell className="hidden whitespace-nowrap text-muted-foreground md:table-cell">{t.account_name}</TableCell>
                      <TableCell className={cn("whitespace-nowrap text-right font-medium tabular-nums", t.amount > 0 && !t.is_transfer && "text-success")}>
                        {money.signed(t.amount)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap pr-3 text-right">
                        {t.has_receipt ? (
                          <Button variant="ghost" size="icon" aria-label={`Receipt for ${t.payee}`} onClick={() => setReceipt(t)}>
                            <Paperclip aria-hidden />
                          </Button>
                        ) : null}
                        <Button variant="ghost" size="icon" aria-label={`Edit ${t.payee}`} onClick={() => setEditing(t)}>
                          <Pencil aria-hidden />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {pages > 1 ? (
                <div className="flex items-center justify-end gap-2 border-t px-4 py-2.5 text-sm text-muted-foreground">
                  Page {page} of {pages}
                  <Button variant="outline" size="icon" aria-label="Previous page" disabled={page === 1} onClick={() => (setPage(page - 1), setSelected(new Set()))}>
                    <ChevronLeft aria-hidden />
                  </Button>
                  <Button variant="outline" size="icon" aria-label="Next page" disabled={page >= pages} onClick={() => (setPage(page + 1), setSelected(new Set()))}>
                    <ChevronRight aria-hidden />
                  </Button>
                </div>
              ) : null}
            </Panel>
          );
        }}
      </Loaded>

      <TransactionDialog
        target={editing}
        onClose={() => setEditing(null)}
        onDelete={(id) => {
          setEditing(null);
          setRemoving([id]);
        }}
        accounts={accounts.data ?? []}
        categories={categories.data ?? []}
      />
      <ImportDialog open={importing} onClose={() => setImporting(false)} resource="transactions" accounts={accountOptions} />
      <ConfirmDialog
        open={removing !== null}
        title={removing?.length === 1 ? "Delete this transaction?" : `Delete ${removing?.length} transactions?`}
        action="Delete"
        busy={remove.isPending}
        onConfirm={() => remove.mutate(removing!)}
        onClose={() => setRemoving(null)}
      >
        Balances and reports will update. You can&apos;t undo this.
      </ConfirmDialog>
      <Dialog open={receipt !== null} onOpenChange={(on) => !on && setReceipt(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogTitle>{receipt?.payee}</DialogTitle>
          <DialogDescription>{receipt ? `${day(receipt.date, "MMMM d, yyyy")} · ${money.exact(Math.abs(receipt.amount))}` : ""}</DialogDescription>
          {receipt ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/api/transactions/${receipt.id}/receipt`} alt={`Receipt from ${receipt.payee}`} className="max-h-[70dvh] w-full rounded-md border object-contain" />
          ) : null}
        </DialogContent>
      </Dialog>
    </Page>
  );
}

function named(rows: { id: number; name: string }[] | undefined): Option[] {
  return (rows ?? []).map((r) => ({ value: String(r.id), label: r.name }));
}
