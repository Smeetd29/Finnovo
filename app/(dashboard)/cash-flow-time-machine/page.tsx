"use client";

import { Plus, Sparkles, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";

import { Choice, ConfirmDialog, RecordDialog } from "@/components/app/form";
import { Loaded, Page, Panel, Stat, StatRow, Tag } from "@/components/app/page";
import { CashRibbon } from "@/components/charts/charts";
import { useAsk } from "@/components/chat/ask";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { day, isoDay } from "@/lib/dates";
import { useApi, useChange, useMoney } from "@/lib/hooks";
import type { Account, Forecast, Lever } from "@/lib/types";
import { useForecast } from "@/lib/use-forecast";
import { cn } from "@/lib/utils";

type Kind = "invoices" | "bills";

export default function ForecastPage() {
  const money = useMoney();
  const { open } = useAsk();
  const [days, setDays] = useState("45");
  const [active, setActive] = useState<Record<string, Lever>>({});
  const levers = useMemo(() => Object.values(active), [active]);
  const forecast = useForecast(Number(days), levers);

  return (
    <Page
      title="Cash forecast"
      description="Your balance carried forward by open invoices, unpaid bills, repeating payments and everyday spending."
      actions={
        <>
          <Choice
            aria-label="How far ahead"
            value={days}
            onChange={setDays}
            className="w-36"
            options={["30", "45", "90", "180"].map((d) => ({ value: d, label: `Next ${d} days` }))}
          />
          <Button variant="outline" onClick={() => open("Walk me through my cash forecast. When is it tightest, and what should I do first?")}>
            <Sparkles aria-hidden /> Explain it
          </Button>
        </>
      }
    >
      <Loaded query={forecast} skeleton="h-[40rem]">
        {(f) => (
          <div className="space-y-6">
            <StatRow>
              <Stat label="Cash today" value={money.whole(f.starting_cash)} />
              <Stat label="Lowest point" value={<span className={cn(f.lowest.balance < f.threshold && "text-critical")}>{money.whole(f.lowest.balance)}</span>}>
                <p className="text-xs text-muted-foreground">
                  {day(f.lowest.date, "EEE, MMM d")}
                  {f.scenario ? ` · ${money.whole(f.scenario.lowest.balance)} with changes` : ""}
                </p>
              </Stat>
              <Stat label={`In ${f.days} days`} value={money.whole(f.ending_balance)}>
                {f.scenario ? <p className="text-xs text-muted-foreground">{money.whole(f.scenario.ending_balance)} with changes</p> : null}
              </Stat>
              <Stat label="Everyday spending" value={money.whole(f.daily_spending)}>
                <p className="text-xs text-muted-foreground">Per day, not counting repeating payments</p>
              </Stat>
            </StatRow>

            <div className="grid gap-6 xl:grid-cols-[minmax(0,1.9fr)_minmax(19rem,1fr)]">
              <Timeline forecast={f} />
              <Panel title="What if you…" description="Tick changes to see their combined effect.">
                {f.suggestions.length ? (
                  <ul className="space-y-1">
                    {f.suggestions.map((s) => (
                      <li key={s.key}>
                        <label className="-mx-2 flex cursor-pointer items-start gap-3 rounded-md p-2 transition-colors hover:bg-muted">
                          <Checkbox
                            className="mt-0.5"
                            checked={s.key in active}
                            onCheckedChange={(on) =>
                              setActive((all) => {
                                const { [s.key]: _, ...rest } = all;
                                return on === true ? { ...rest, [s.key]: s.lever } : rest;
                              })
                            }
                          />
                          <span className="min-w-0 space-y-0.5 text-sm">
                            <span className="block font-medium">{s.title}</span>
                            <span className="block text-muted-foreground">{s.detail}</span>
                            <span className="block text-success">Lifts the low point by {money.whole(s.raises_low_by)}</span>
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Nothing on your books would raise the lowest point. Add invoices and bills to see options here.
                  </p>
                )}
              </Panel>
            </div>

            <div className="grid gap-6 xl:grid-cols-2">
              <Ledger kind="invoices" forecast={f} />
              <Ledger kind="bills" forecast={f} />
            </div>

            <Panel title="Repeating payments" description="Spotted from your transactions and carried forward on the same rhythm.">
              {f.recurring.length ? (
                <ul className="grid gap-x-8 sm:grid-cols-2 xl:grid-cols-3">
                  {f.recurring.map((r) => (
                    <li key={`${r.payee}${r.amount}`} className="flex items-baseline justify-between gap-4 border-b py-2.5 text-sm">
                      <span className="min-w-0 truncate">{r.payee}</span>
                      <span className="shrink-0 text-muted-foreground">
                        <span className={cn("font-medium tabular-nums text-foreground", r.amount > 0 && "text-success")}>
                          {money.signed(r.amount)}
                        </span>{" "}
                        {r.every}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">None yet. A payee needs three regular payments to appear.</p>
              )}
            </Panel>
          </div>
        )}
      </Loaded>
    </Page>
  );
}

function Timeline({ forecast: f }: { forecast: Forecast }) {
  const money = useMoney();
  const [index, setIndex] = useState<number | null>(null);
  const at = Math.min(index ?? f.lowest.day - 1, f.points.length - 1);
  const point = f.points[at];
  return (
    <Panel>
      <CashRibbon
        forecast={f}
        height={300}
        picked={point.date}
        onPick={(date) => setIndex(f.points.findIndex((p) => p.date === date))}
      />
      <div className="mt-4 border-t pt-4">
        <input
          type="range"
          min={0}
          max={f.points.length - 1}
          value={at}
          onChange={(e) => setIndex(Number(e.target.value))}
          aria-label="Day to inspect"
          aria-valuetext={`${day(point.date, "EEEE, MMMM d")}, ${money.whole(point.balance)}`}
          className="w-full accent-[var(--series-1)]"
        />
        <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 text-sm">
          <p className="font-medium">
            {day(point.date, "EEEE, MMM d")}{" "}
            <span className="font-normal text-muted-foreground">
              in {point.day} {point.day === 1 ? "day" : "days"}
            </span>
          </p>
          <p>
            <span className="font-semibold tabular-nums">{money.whole(point.balance)}</span>{" "}
            <span className="text-muted-foreground">
              likely {money.whole(point.low)} to {money.whole(point.high)}
            </span>
          </p>
        </div>
        <ul className="mt-2 min-h-12 space-y-1 text-sm text-muted-foreground">
          {point.events.map((e, i) => (
            <li key={i} className="flex justify-between gap-4">
              <span>
                {e.label} <span className="text-xs">({e.source})</span>
              </span>
              <span className="tabular-nums">{money.signed(e.amount)}</span>
            </li>
          ))}
          {point.events.length ? null : <li>Everyday spending only</li>}
        </ul>
      </div>
    </Panel>
  );
}

function Ledger({ kind, forecast: f }: { kind: Kind; forecast: Forecast }) {
  const money = useMoney();
  const accounts = useApi<Account[]>("accounts");
  const [adding, setAdding] = useState(false);
  const [settling, setSettling] = useState<{ id: number; name: string; amount: number } | null>(null);
  const [removing, setRemoving] = useState<{ id: number; name: string } | null>(null);
  const invoices = kind === "invoices";
  const noun = invoices ? "invoice" : "bill";

  const add = useChange((v: Record<string, string>) => api.post(kind, v), {
    success: `${invoices ? "Invoice" : "Bill"} added`,
    quiet: true,
    onDone: () => setAdding(false),
  });
  const settle = useChange(
    (v: Record<string, string>) => api.post(`${kind}/${settling!.id}/settle`, { account: Number(v.account), paid_on: v.paid_on }),
    { success: "Marked as paid and added to your transactions", quiet: true, onDone: () => setSettling(null) },
  );
  const remove = useChange((id: number) => api.delete(`${kind}/${id}`), {
    success: "Removed",
    onDone: () => setRemoving(null),
  });

  const rows = invoices
    ? f.receivables.map((r) => ({ ...r, name: r.customer }))
    : f.payables.map((p) => ({ ...p, name: p.payee }));
  const total = rows.reduce((s, r) => s + r.amount, 0);

  return (
    <Panel
      title={invoices ? "Money coming in" : "Bills to pay"}
      description={`${money.whole(total)} across ${rows.length} open ${rows.length === 1 ? noun : `${noun}s`}`}
      actions={
        <Button variant="outline" size="sm" onClick={() => (add.reset(), setAdding(true))}>
          <Plus aria-hidden /> Add {noun}
        </Button>
      }
    >
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="pl-0">{invoices ? "Customer" : "Payee"}</TableHead>
            <TableHead>Due</TableHead>
            {invoices ? <TableHead>Likely paid</TableHead> : null}
            <TableHead className="text-right">Amount</TableHead>
            <TableHead className="w-0 pr-0">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.id}>
              <TableCell className="pl-0">
                <p className="font-medium">{r.name}</p>
                <p className="text-xs text-muted-foreground">
                  {"late_pct" in r
                    ? r.paid_invoices
                      ? `${r.late_pct}% likely late`
                      : "No payment history yet"
                    : r.kind}
                </p>
              </TableCell>
              <TableCell className="whitespace-nowrap">
                {r.overdue_days ? <Tag tone="critical">{r.overdue_days} days late</Tag> : day(r.due_date)}
              </TableCell>
              {invoices ? (
                <TableCell className="whitespace-nowrap text-muted-foreground">
                  {"expected_date" in r ? day(r.expected_date) : null}
                </TableCell>
              ) : null}
              <TableCell className="text-right font-medium tabular-nums">{money.exact(r.amount)}</TableCell>
              <TableCell className="whitespace-nowrap pr-0 text-right [&>*]:align-middle">
                <Button variant="ghost" size="sm" onClick={() => (settle.reset(), setSettling(r))}>
                  Mark paid
                </Button>
                <Button variant="ghost" size="icon" aria-label={`Remove ${r.name}`} onClick={() => setRemoving(r)}>
                  <Trash2 aria-hidden />
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {rows.length ? null : <p className="py-6 text-center text-sm text-muted-foreground">No open {noun}s.</p>}

      <RecordDialog
        open={adding}
        onClose={() => setAdding(false)}
        title={`Add ${noun}`}
        submitLabel={`Add ${noun}`}
        initial={{ due_date: isoDay(new Date()), kind: "Vendor payments" }}
        fields={[
          invoices
            ? { name: "customer", label: "Customer", hint: "Reuses the customer if the name matches." }
            : { name: "payee", label: "Payee" },
          ...(invoices ? [] : [{ name: "kind", label: "Type", hint: "Matched to a category when you pay it." }]),
          { name: "amount", label: "Amount", type: "money", half: true },
          { name: "due_date", label: "Due date", type: "date", half: true },
        ]}
        error={add.error}
        busy={add.isPending}
        onSubmit={add.mutate}
      />
      <RecordDialog
        open={settling !== null}
        onClose={() => setSettling(null)}
        title={settling ? `Mark ${settling.name} as paid` : ""}
        description={
          settling
            ? `This adds ${money.exact(settling.amount)} ${invoices ? "in" : "out"} to your transactions.`
            : undefined
        }
        submitLabel="Mark paid"
        initial={{ account: String(accounts.data?.[0]?.id ?? ""), paid_on: f.today }}
        fields={[
          {
            name: "account",
            label: invoices ? "Paid into" : "Paid from",
            type: "select",
            options: (accounts.data ?? []).map((a) => ({ value: String(a.id), label: a.name })),
          },
          { name: "paid_on", label: "Paid on", type: "date" },
        ]}
        error={settle.error}
        busy={settle.isPending}
        onSubmit={settle.mutate}
      />
      <ConfirmDialog
        open={removing !== null}
        title={`Remove this ${noun}?`}
        action="Remove"
        busy={remove.isPending}
        onConfirm={() => remove.mutate(removing!.id)}
        onClose={() => setRemoving(null)}
      >
        {removing?.name} will no longer count in your forecast.
      </ConfirmDialog>
    </Panel>
  );
}
