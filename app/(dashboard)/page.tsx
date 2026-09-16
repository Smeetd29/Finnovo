"use client";

import { ArrowRight, CircleAlert, CircleCheck, Sparkles, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { Choice } from "@/components/app/form";
import { Delta, Empty, Loaded, Page, Panel, Stat, StatRow } from "@/components/app/page";
import { StarterKit } from "@/components/app/starter";
import { CashRibbon, FlowChart, RankedBars } from "@/components/charts/charts";
import { useAsk } from "@/components/chat/ask";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { query } from "@/lib/api";
import { day, rangeDates, type RangeKey, RANGES } from "@/lib/dates";
import { useApi, useMoney, useSession } from "@/lib/hooks";
import type { Account, Alert, Summary, TransactionPage } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useForecast } from "@/lib/use-forecast";

const LEVEL = {
  critical: { icon: CircleAlert, color: "text-critical", word: "Urgent" },
  warning: { icon: TriangleAlert, color: "text-warning", word: "Worth a look" },
  good: { icon: CircleCheck, color: "text-success", word: "All good" },
};

export default function OverviewPage() {
  const user = useSession().data?.user;
  const accounts = useApi<Account[]>("accounts");
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const name = user?.display_name ? `, ${user.display_name}` : "";

  return (
    <Page title={`${greeting}${name}`}>
      {accounts.data?.length === 0 ? (
        <StarterKit />
      ) : (
        <>
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1.9fr)_minmax(19rem,1fr)]">
            <CashPanel />
            <Attention />
          </div>
          <Period accounts={accounts.data ?? []} />
        </>
      )}
    </Page>
  );
}

function CashPanel() {
  const money = useMoney();
  const forecast = useForecast(45);
  return (
    <Loaded query={forecast} skeleton="h-[26rem]">
      {(f) => (
        <Panel className="h-full">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-sm text-muted-foreground">Cash across all accounts, after card balances</p>
              <p className="mt-1 text-4xl font-semibold tracking-tight">{money.exact(f.starting_cash)}</p>
              <p className="mt-1.5 text-sm text-muted-foreground">
                {f.first_shortfall ? (
                  <>
                    Projected to fall below your {money.whole(f.threshold)} floor on{" "}
                    <span className="font-medium text-critical">{day(f.first_shortfall.date)}</span>
                  </>
                ) : (
                  <>
                    Lowest point ahead is {money.whole(f.lowest.balance)} on {day(f.lowest.date)}
                  </>
                )}
              </p>
            </div>
            <Button variant="outline" size="sm" asChild>
              <Link href="/cash-flow-time-machine">
                Test changes <ArrowRight aria-hidden />
              </Link>
            </Button>
          </div>
          <CashRibbon forecast={f} height={400} />
        </Panel>
      )}
    </Loaded>
  );
}

function Attention() {
  const alerts = useApi<Alert[]>("alerts");
  const { open } = useAsk();
  return (
    <Panel title="Needs your attention">
      <Loaded query={alerts}>
        {(rows) => (
          <ul className="-my-1 divide-y">
            {rows.map((a) => {
              const { icon: Icon, color, word } = LEVEL[a.level];
              return (
                <li key={a.title} className="flex gap-3 py-3.5">
                  <Icon className={cn("mt-0.5 size-4 shrink-0", color)} aria-label={word} />
                  <div className="min-w-0 flex-1 space-y-1">
                    <Link href={a.href} className="block text-sm font-medium hover:underline">
                      {a.title}
                    </Link>
                    <p className="text-sm text-muted-foreground">{a.detail}</p>
                    <button
                      type="button"
                      onClick={() => open(a.ask)}
                      className="inline-flex items-center gap-1.5 pt-0.5 text-sm font-medium text-primary hover:underline"
                    >
                      <Sparkles className="size-3.5" aria-hidden /> Ask what to do
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Loaded>
    </Panel>
  );
}

function Period({ accounts }: { accounts: Account[] }) {
  const money = useMoney();
  const [range, setRange] = useState<RangeKey>("30");
  const [custom, setCustom] = useState(rangeDates("30"));
  const [account, setAccount] = useState("all");
  const dates = range === "custom" ? custom : rangeDates(range);
  const valid = Boolean(dates.start && dates.end && dates.start <= dates.end);
  const params = query({ ...dates, account: account === "all" ? null : account });
  const summary = useApi<Summary>(`summary${params}`, { enabled: valid });
  const recent = useApi<TransactionPage>(
    `transactions${query({ ...dates, account: account === "all" ? null : account, page_size: 6 })}`,
    { enabled: valid },
  );

  return (
    <section className="space-y-4" aria-label="Activity for a period">
      <div className="flex flex-wrap items-center gap-2">
        <Choice
          aria-label="Period"
          value={range}
          onChange={(v) => setRange(v as RangeKey)}
          options={RANGES}
          className="w-40"
        />
        {range === "custom" ? (
          <>
            <Input type="date" aria-label="From" className="w-auto bg-card" max={custom.end} value={custom.start} onChange={(e) => setCustom((c) => ({ ...c, start: e.target.value }))} />
            <Input type="date" aria-label="To" className="w-auto bg-card" min={custom.start} value={custom.end} onChange={(e) => setCustom((c) => ({ ...c, end: e.target.value }))} />
          </>
        ) : null}
        <Choice
          aria-label="Account"
          value={account}
          onChange={setAccount}
          options={[{ value: "all", label: "All accounts" }, ...accounts.map((a) => ({ value: String(a.id), label: a.name }))]}
          className="w-48"
        />
      </div>

      <Loaded query={summary} skeleton="h-[32rem]">
        {(s) => (
          <div className="space-y-6">
            <StatRow>
              <Stat label="Income" value={money.exact(s.income)}>
                <Delta value={s.changes.income} />
              </Stat>
              <Stat label="Spending" value={money.exact(s.expenses)}>
                <Delta value={s.changes.expenses} goodWhen="down" />
              </Stat>
              <Stat label="Left over" value={money.exact(s.net)}>
                <Delta value={s.changes.net} />
              </Stat>
              <Stat label="Savings rate" value={s.savings_rate_pct === null ? "No income" : `${s.savings_rate_pct}%`}>
                <p className="text-xs text-muted-foreground">Share of income kept</p>
              </Stat>
            </StatRow>

            <div className="grid gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
              <Panel title="Income and spending" description={s.range.days > 42 ? "By week" : "By day"}>
                <FlowChart days={s.days} />
              </Panel>
              <Panel
                title="Where it went"
                actions={
                  <Link href="/categories" className="text-sm font-medium text-primary hover:underline">
                    Budgets
                  </Link>
                }
              >
                {s.categories.length ? (
                  <RankedBars
                    format={money.whole}
                    rows={foldSmall(s.categories).map((c) => ({
                      key: c.name,
                      label: c.name,
                      value: c.spent,
                      note: <span className="text-xs text-muted-foreground tabular-nums">{c.share_pct.toFixed(0)}%</span>,
                    }))}
                  />
                ) : (
                  <p className="text-sm text-muted-foreground">No spending in this period.</p>
                )}
              </Panel>
            </div>
          </div>
        )}
      </Loaded>

      <Panel
        title="Latest transactions"
        actions={
          <Link href="/transactions" className="text-sm font-medium text-primary hover:underline">
            See all
          </Link>
        }
      >
        <Loaded query={recent} skeleton="h-48">
          {(page) =>
            page.results.length ? (
              <ul className="divide-y">
                {page.results.map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-4 py-2.5 text-sm first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{t.payee}</p>
                      <p className="truncate text-muted-foreground">
                        {day(t.date)} · {t.is_transfer ? "Transfer" : (t.category_name ?? "Uncategorized")} · {t.account_name}
                      </p>
                    </div>
                    <span className={cn("shrink-0 font-medium tabular-nums", t.amount > 0 && !t.is_transfer && "text-success")}>
                      {money.signed(t.amount)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="No transactions in this period">Choose a longer period to see more.</Empty>
            )
          }
        </Loaded>
      </Panel>
    </section>
  );
}

/** Keep the list readable: seven rows, with the tail combined. */
function foldSmall(rows: Summary["categories"]) {
  if (rows.length <= 7) return rows;
  const tail = rows.slice(6);
  return [
    ...rows.slice(0, 6),
    {
      id: null,
      name: `${tail.length} smaller categories`,
      spent: tail.reduce((s, c) => s + c.spent, 0),
      share_pct: tail.reduce((s, c) => s + c.share_pct, 0),
      change_pct: null,
    },
  ];
}
