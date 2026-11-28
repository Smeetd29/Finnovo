"use client";

import { ArrowRight, CircleAlert, CircleCheck, PiggyBank, Sparkles, TrendingDown, TrendingUp, TriangleAlert, Wallet } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { Choice } from "@/components/app/form";
import { Delta, Empty, Loaded, Panel, Stat, StatRow } from "@/components/app/page";
import { StarterKit } from "@/components/app/starter";
import { ActivityChart, CashRibbon, FlowChart, NetChart, SpendingDonut } from "@/components/charts/charts";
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

const ON_BLUE = "h-10 w-full border-white/30 bg-white/10 text-white [&_svg]:text-white [&_svg]:opacity-100";

export default function OverviewPage() {
  const user = useSession().data?.user;
  const money = useMoney();
  const accounts = useApi<Account[]>("accounts");
  const [range, setRange] = useState<RangeKey>("30");
  const [custom, setCustom] = useState(rangeDates("30"));
  const [account, setAccount] = useState("all");
  const dates = range === "custom" ? custom : rangeDates(range);
  const valid = Boolean(dates.start && dates.end && dates.start <= dates.end);
  const filters = { ...dates, account: account === "all" ? null : account };
  const summary = useApi<Summary>(`summary${query(filters)}`, { enabled: valid });
  const recent = useApi<TransactionPage>(`transactions${query({ ...filters, page_size: 8 })}`, { enabled: valid });
  const empty = accounts.data?.length === 0;

  return (
    <main className="pb-16">
      <title>Overview · Finovo</title>
      <div className="bg-brand px-4 pb-20 pt-7 text-white sm:px-6">
        <div className="mx-auto max-w-screen-2xl space-y-6 lg:px-0">
          <div className="space-y-2">
            <h1 className="text-balance text-2xl font-semibold tracking-tight md:text-3xl">
              Welcome back{user?.display_name ? `, ${user.display_name}` : ""} <span aria-hidden>👋</span>
            </h1>
            <p className="max-w-2xl text-pretty text-sm md:text-base">
              Your cash flow, spending mix and what needs attention, in one place.
            </p>
          </div>
          {empty ? null : (
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
              <Choice
                aria-label="Account"
                value={account}
                onChange={setAccount}
                options={[{ value: "all", label: "All accounts" }, ...(accounts.data ?? []).map((a) => ({ value: String(a.id), label: a.name }))]}
                className={cn(ON_BLUE, "sm:w-56")}
              />
              <Choice
                aria-label="Period"
                value={range}
                onChange={(v) => setRange(v as RangeKey)}
                options={RANGES}
                className={cn(ON_BLUE, "sm:w-44")}
              />
              {range === "custom" ? (
                <>
                  <Input type="date" aria-label="From" className="h-10 w-full bg-white text-foreground sm:w-auto" max={custom.end} value={custom.start} onChange={(e) => setCustom((c) => ({ ...c, start: e.target.value }))} />
                  <Input type="date" aria-label="To" className="h-10 w-full bg-white text-foreground sm:w-auto" min={custom.start} value={custom.end} onChange={(e) => setCustom((c) => ({ ...c, end: e.target.value }))} />
                </>
              ) : (
                <span className="text-sm">
                  {day(dates.start)} – {day(dates.end, "MMM d, yyyy")}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="mx-auto -mt-12 max-w-screen-2xl space-y-8 px-4 sm:px-6">
        {empty ? (
          <div className="rounded-xl bg-card p-2 shadow-md">
            <StarterKit />
          </div>
        ) : (
          <>
            <Loaded query={summary} skeleton="h-32 rounded-xl border bg-card">
              {(s) => (
                <StatRow>
                  <Stat label="Remaining" value={money.exact(s.net)} icon={<Wallet className="text-emerald-500" />}>
                    <Delta value={s.changes.net} />
                  </Stat>
                  <Stat label="Income" value={money.exact(s.income)} icon={<TrendingUp className="text-blue-500" />}>
                    <Delta value={s.changes.income} />
                  </Stat>
                  <Stat label="Spending" value={money.exact(s.expenses)} icon={<TrendingDown className="text-pink-500" />}>
                    <Delta value={s.changes.expenses} goodWhen="down" />
                  </Stat>
                  <Stat label="Savings rate" value={s.savings_rate_pct === null ? "No income" : `${s.savings_rate_pct}%`} icon={<PiggyBank className="text-violet-500" />}>
                    <p className="text-xs text-muted-foreground">Of income after spending</p>
                  </Stat>
                </StatRow>
              )}
            </Loaded>

            <Section title="Cash flow" description="Money in, money out and what was left over time">
              <Loaded query={summary} skeleton="h-[34rem]">
                {(s) => {
                  const step = s.range.days > 42 ? "By week" : "By day";
                  return (
                    <div className="grid gap-6 lg:grid-cols-5">
                      <Panel title="Cash activity" description={step} className="lg:col-span-3">
                        <ActivityChart days={s.days} className="h-72 lg:h-[29.5rem]" />
                      </Panel>
                      <div className="grid min-w-0 gap-6 lg:col-span-2">
                        <Panel title="Net cash flow" description="Income minus spending">
                          <NetChart days={s.days} height={170} />
                        </Panel>
                        <Panel title="Income vs spending" description={step}>
                          <FlowChart days={s.days} height={170} />
                        </Panel>
                      </div>
                    </div>
                  );
                }}
              </Loaded>
            </Section>

            <Section title="What's ahead" description="Your balance carried forward, and what to deal with first">
              <div className="grid gap-6 lg:grid-cols-5">
                <div className="min-w-0 lg:col-span-3">
                  <CashPanel />
                </div>
                <div className="min-w-0 lg:col-span-2">
                  <Attention />
                </div>
              </div>
            </Section>

            <Section title="Spending & categories" description="Where the money went, and the latest activity">
              <div className="grid gap-6 lg:grid-cols-5">
                <Panel
                  title="Categories"
                  className="lg:col-span-2"
                  actions={
                    <Link href="/categories" className="text-sm font-medium text-primary hover:underline">
                      Budgets
                    </Link>
                  }
                >
                  <Loaded query={summary}>
                    {(s) =>
                      s.categories.length ? (
                        <SpendingDonut rows={foldSmall(s.categories)} format={money.whole} />
                      ) : (
                        <p className="text-sm text-muted-foreground">No spending in this period.</p>
                      )
                    }
                  </Loaded>
                </Panel>
                <Panel
                  title="Latest transactions"
                  className="lg:col-span-3"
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
              </div>
            </Section>
          </>
        )}
      </div>
    </main>
  );
}

function Section({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <div className="border-b pb-2">
        <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {children}
    </section>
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
          <CashRibbon forecast={f} height={412} />
        </Panel>
      )}
    </Loaded>
  );
}

function Attention() {
  const alerts = useApi<Alert[]>("alerts");
  const { open } = useAsk();
  return (
    <Panel title="Needs your attention" className="h-full">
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

/** Keep the list readable: six rows, with the tail combined. */
function foldSmall(rows: Summary["categories"]) {
  if (rows.length <= 5) return rows;
  const tail = rows.slice(5);
  return [
    ...rows.slice(0, 5),
    {
      id: null,
      name: `${tail.length} smaller categories`,
      spent: tail.reduce((s, c) => s + c.spent, 0),
      share_pct: tail.reduce((s, c) => s + c.share_pct, 0),
      change_pct: null,
    },
  ];
}
