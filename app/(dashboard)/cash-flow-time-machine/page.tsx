"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  DollarSign,
  Flag,
  LineChart as LineChartIcon,
  Receipt,
  TrendingDown,
  TrendingUp,
  Users,
} from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { formatCurrency } from "@/lib/utils";
import { getCashFlowTimeMachineDemo, type CashFlowDemoPoint, type CashFlowTimeMachineDemo } from "@/lib/cash-flow-time-machine-demo";

type ChartSeriesMode = "predicted_only" | "actual_vs_predicted";
type TimeViewMode = "weekly" | "monthly";

function getTickDays(viewMode: TimeViewMode) {
  // Recharts expects numeric x values.
  if (viewMode === "monthly") return [15, 30, 45];
  return [7, 14, 21, 28, 35, 42];
}

function riskBadgeForDay(point: CashFlowDemoPoint, startingCash: number, shortageThreshold: number) {
  if (point.predictedBalance <= shortageThreshold) {
    return <Badge variant="destructive">Shortage risk: HIGH</Badge>;
  }
  if (point.predictedBalance <= startingCash * 0.9) {
    return <Badge variant="secondary">Shortage risk: MEDIUM</Badge>;
  }
  return <Badge variant="outline">Shortage risk: LOW</Badge>;
}

function formatDelta(delta: number) {
  const abs = Math.abs(delta);
  if (delta === 0) return formatCurrency(0);
  return `${delta > 0 ? "+" : "-"}${formatCurrency(abs)}`;
}

function buildCashFlowTooltipLabel(point: CashFlowDemoPoint, timeView: TimeViewMode) {
  if (timeView === "monthly") {
    const bucket =
      point.day <= 15 ? "Mid-month" : point.day <= 30 ? "Month 1" : point.day <= 45 ? "Month 2" : "Forecast";
    return `Day ${point.day} (${bucket})`;
  }
  return `Day ${point.day} (Week view)`;
}

function sum<T>(arr: T[], fn: (x: T) => number) {
  return arr.reduce((acc, x) => acc + fn(x), 0);
}

export default function CashFlowTimeMachinePage() {
  const demo: CashFlowTimeMachineDemo = useMemo(() => getCashFlowTimeMachineDemo(), []);

  const [chartSeriesMode, setChartSeriesMode] = useState<ChartSeriesMode>("actual_vs_predicted");
  const [timeView, setTimeView] = useState<TimeViewMode>("weekly");
  const [selectedDay, setSelectedDay] = useState<number>(12);

  const selectedPoint = demo.daily[selectedDay - 1]!;
  const prevPoint = selectedDay > 1 ? demo.daily[selectedDay - 2]! : null;
  const netDelta = prevPoint ? selectedPoint.predictedBalance - prevPoint.predictedBalance : selectedPoint.predictedBalance - demo.startingCash;

  const shortageDay = useMemo(() => {
    const p = demo.daily.find((d) => d.isShortageZone);
    return p?.day ?? null;
  }, [demo.daily]);

  const nextWeekWindow = useMemo(() => {
    const start = 7; // next 7 days: Day 8..14 in a 1-indexed scheme
    const end = 14;
    const within = demo.daily.filter((d) => d.day >= start + 1 && d.day <= end);
    return within;
  }, [demo.daily]);

  const vendorSpike = useMemo(() => {
    const withOut = nextWeekWindow.slice();
    withOut.sort((a, b) => b.outgoingPayables - a.outgoingPayables);
    const spike = withOut[0];
    if (!spike) return null;
    const items = demo.payables.filter((p) => p.dueDay === spike.day);
    const topCategory = items.sort((a, b) => b.amountDue - a.amountDue)[0]?.category ?? "Vendor Payments";
    return { day: spike.day, amount: spike.outgoingPayables, topCategory, items };
  }, [demo.payables, nextWeekWindow]);

  const lateCustomers = useMemo(() => {
    const sorted = demo.receivables.slice().sort((a, b) => b.probabilityLatePct - a.probabilityLatePct);
    return sorted;
  }, [demo.receivables]);

  const riskyReceivables = useMemo(() => lateCustomers.filter((c) => c.probabilityLatePct >= 60).slice(0, 2), [lateCustomers]);

  const payablesWindowForForecast = useMemo(() => {
    const endDay = 21;
    return demo.payables.filter((p) => p.dueDay >= 1 && p.dueDay <= endDay);
  }, [demo.payables]);

  const payablesByCategory = useMemo(() => {
    const map = new Map<string, { category: string; total: number; maxDue: number; maxDueDay: number }>();
    for (const p of payablesWindowForForecast) {
      const existing = map.get(p.category) ?? { category: p.category, total: 0, maxDue: 0, maxDueDay: p.dueDay };
      existing.total += p.amountDue;
      if (p.amountDue > existing.maxDue) {
        existing.maxDue = p.amountDue;
        existing.maxDueDay = p.dueDay;
      }
      map.set(p.category, existing);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [payablesWindowForForecast]);

  const discretionaryThisWeek = useMemo(() => {
    // "This week" => Days 1..7
    const items = demo.payables.filter((p) => p.category === "Marketing" && p.dueDay >= 1 && p.dueDay <= 7);
    return sum(items, (x) => x.amountDue);
  }, [demo.payables]);

  const suggestions = useMemo(() => {
    const actions: Array<{
      id: string;
      label: string;
      detail: string;
      impactText: string;
      tone: "high" | "medium" | "low";
    }> = [];

    if (riskyReceivables[0]) {
      const c = riskyReceivables[0];
      const impact = Math.round(c.amountDue * 0.4);
      actions.push({
        id: "follow-up-customer",
        label: `Follow up with ${c.name}`,
        detail: `They have a ${c.probabilityLatePct}% late-payment probability (expected delay: ${c.expectedDelayDays} days).`,
        impactText: `Estimated liquidity: +${formatCurrency(impact)}`,
        tone: "high",
      });
    }

    if (vendorSpike) {
      actions.push({
        id: "delay-vendor-payment",
        label: "Delay vendor payment by 3 days",
        detail: `A payments spike is forecast around Day ${vendorSpike.day} (${vendorSpike.topCategory}).`,
        impactText: `Estimated liquidity: +${formatCurrency(vendorSpike.amount)}`,
        tone: "medium",
      });
    }

    if (discretionaryThisWeek > 0) {
      actions.push({
        id: "reduce-discretionary",
        label: "Reduce discretionary expenses this week",
        detail: `Marketing/Discretionary costs are due soon (Day 1..7).`,
        impactText: `Estimated liquidity: +${formatCurrency(discretionaryThisWeek)}`,
        tone: "medium",
      });
    }

    // Ensure we always return something.
    if (actions.length === 0) {
      actions.push({
        id: "set-reminders",
        label: "Set payment reminders",
        detail: "Start early to prevent small delays from becoming cash shortages.",
        impactText: "Estimated liquidity: +₹ (demo)",
        tone: "low",
      });
    }

    return actions.slice(0, 3);
  }, [discretionaryThisWeek, riskyReceivables, vendorSpike]);

  const [doneIds, setDoneIds] = useState<Record<string, boolean>>({});

  const smartInsights = useMemo(() => {
    const parts: string[] = [];

    if (shortageDay) {
      parts.push(`Cash shortage is expected around Day ${shortageDay}.`);
    } else {
      parts.push("Cash flow looks stable across the next 45 days.");
    }

    if (riskyReceivables[0]) {
      const c = riskyReceivables[0];
      parts.push(`Delayed receivables from ${c.name} are pulling cash down (late probability ${c.probabilityLatePct}%).`);
    }

    if (vendorSpike) {
      parts.push(`A vendor/expense spike appears near Day ${vendorSpike.day} (${vendorSpike.topCategory}).`);
    }

    return parts;
  }, [riskyReceivables, shortageDay, vendorSpike]);

  const predictedBalanceDay45 = demo.daily[44]!.predictedBalance;
  const lowestPoint = useMemo(() => {
    return demo.daily.slice().sort((a, b) => a.predictedBalance - b.predictedBalance)[0]!;
  }, [demo.daily]);

  const tickDays = getTickDays(timeView);

  return (
    <div className="max-w-screen-2xl mx-auto w-full pb-10 pt-6 space-y-6">
      <div className="space-y-2">
        <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-white/90">
              <LineChartIcon className="size-5" />
              <h1 className="text-2xl lg:text-3xl font-semibold">Cash Flow Time Machine</h1>
            </div>
            <p className="text-sm lg:text-base text-muted-foreground">
              See your business finances 45 days into the future
            </p>
            <p className="text-xs lg:text-sm text-muted-foreground max-w-2xl">
              Dummy prediction engine (no API keys). We estimate incoming receivables, upcoming bills,
              and show risk alerts + actions in plain language.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge variant="secondary">Day 45: {formatCurrency(predictedBalanceDay45)}</Badge>
            <Badge variant={lowestPoint.day <= (shortageDay ?? 12) ? "destructive" : "outline"}>
              Lowest: Day {lowestPoint.day} {formatCurrency(lowestPoint.predictedBalance)}
            </Badge>
            <Badge variant="outline">Confidence: {demo.confidence}</Badge>
          </div>
        </div>
      </div>

      {/* Main chart + right panels */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <Card className="border-none drop-shadow-sm">
            <CardHeader className="gap-y-2 lg:flex-row lg:items-start lg:justify-between">
              <div className="space-y-1">
                <CardTitle className="text-xl">Future cash flow (predicted)</CardTitle>
                <div className="text-sm text-muted-foreground">
                  Dips (red) and peaks (green). Use slider below to inspect any day.
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <div className="w-full sm:w-[240px]">
                  <Select value={chartSeriesMode} onValueChange={(v) => setChartSeriesMode(v as ChartSeriesMode)}>
                    <SelectTrigger className="h-9 rounded-md px-3">
                      <SelectValue placeholder="Actual vs predicted" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="predicted_only">Predicted only</SelectItem>
                      <SelectItem value="actual_vs_predicted">Actual vs predicted</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="w-full sm:w-[200px]">
                  <Select value={timeView} onValueChange={(v) => setTimeView(v as TimeViewMode)}>
                    <SelectTrigger className="h-9 rounded-md px-3">
                      <SelectValue placeholder="Weekly / monthly" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="weekly">Weekly view</SelectItem>
                      <SelectItem value="monthly">Monthly view</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </CardHeader>

            <CardContent>
              <div className="mb-3 flex flex-wrap gap-2 items-center">
                <Badge variant="destructive" className="bg-red-500/15 text-red-500 border-red-500/20">
                  Dips: shortage zone
                </Badge>
                <Badge variant="outline" className="text-emerald-400 border-emerald-400/30 bg-emerald-400/10">
                  Peaks: surplus zone
                </Badge>
                <Badge variant="secondary">Selected day: Day {selectedDay}</Badge>
              </div>

              <div className="h-[360px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={demo.daily} margin={{ top: 10, right: 12, left: -10, bottom: 10 }}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis
                      dataKey="day"
                      ticks={tickDays}
                      tickFormatter={(v) => {
                        if (timeView === "monthly") return `D${v}`;
                        return `W${Math.ceil(v / 7)}`;
                      }}
                      tick={{ fontSize: 11 }}
                      allowDecimals={false}
                      domain={[1, 45]}
                    />
                    <YAxis tickFormatter={(v) => formatCurrency(v)} width={80} />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload || payload.length === 0) return null;
                        const p = payload[0]!.payload as CashFlowDemoPoint;
                        const label = buildCashFlowTooltipLabel(p, timeView);
                        return (
                          <div className="rounded-md border bg-background p-3 shadow-sm">
                            <div className="font-medium">{label}</div>
                            <div className="text-sm text-muted-foreground">
                              Predicted: {formatCurrency(p.predictedBalance)}
                            </div>
                            {chartSeriesMode === "actual_vs_predicted" ? (
                              <div className="text-sm text-muted-foreground">
                                Actual: {formatCurrency(p.actualBalance)}
                              </div>
                            ) : null}
                            <div className="text-xs text-muted-foreground mt-1">
                              Incoming: {formatCurrency(p.incomingReceivables)} • Outgoing: {formatCurrency(p.outgoingPayables)}
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey="predictedBalance"
                      stroke="#3d82f6"
                      strokeWidth={2.3}
                      dot={(props: any) => {
                        const p = props.payload as CashFlowDemoPoint;
                        const isSelected = p.day === selectedDay;
                        const fill = p.isShortageZone
                          ? "#ef4444"
                          : p.isSurplusZone
                            ? "#22c55e"
                            : "#3d82f6";
                        const r = isSelected ? 6 : p.isShortageZone || p.isSurplusZone ? 4.2 : 3.2;
                        return (
                          <circle
                            cx={props.cx}
                            cy={props.cy}
                            r={r}
                            fill={fill}
                            stroke={isSelected ? "#ffffff" : "none"}
                            strokeWidth={isSelected ? 2 : 0}
                          />
                        );
                      }}
                      activeDot={false}
                    />
                    {chartSeriesMode === "actual_vs_predicted" ? (
                      <Line
                        type="monotone"
                        dataKey="actualBalance"
                        stroke="#94a3b8"
                        strokeWidth={1.6}
                        dot={false}
                      />
                    ) : null}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="lg:col-span-1 space-y-6">
          {/* Risk Alerts */}
          <Card className="border-none shadow-none">
            <CardHeader className="pb-3">
              <CardTitle className="text-lg flex items-center gap-2">
                <AlertTriangle className="size-4" />
                Risk alerts
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {shortageDay ? (
                <div className="rounded-md border p-3 bg-red-500/10">
                  <Badge
                    variant="destructive"
                    className="bg-red-500/10 text-red-500 border-red-500/20"
                  >
                    Cash shortage expected in {shortageDay} days
                  </Badge>
                  <div className="text-xs text-muted-foreground mt-2">
                    Lowest balance: Day {lowestPoint.day}. Inspect details using the timeline slider.
                  </div>
                </div>
              ) : (
                <div className="rounded-md border p-3">
                  <Badge variant="secondary">No shortage expected</Badge>
                  <div className="text-xs text-muted-foreground mt-2">Dummy confidence indicates stable cashflow.</div>
                </div>
              )}

              {vendorSpike ? (
                <div className="rounded-md border p-3 bg-yellow-500/10">
                  <Badge
                    variant="secondary"
                    className="bg-yellow-500/15 text-yellow-600 border-yellow-500/25"
                  >
                    Vendor payments spike next week (Day {vendorSpike.day})
                  </Badge>
                  <div className="text-xs text-muted-foreground mt-2">
                    Biggest outflow in Days {8}–{14}. Category focus: {vendorSpike.topCategory}.
                  </div>
                </div>
              ) : null}

              {riskyReceivables.length > 0 ? (
                <div className="rounded-md border p-3">
                  <Badge variant="outline" className="text-amber-500 border-amber-500/30 bg-amber-500/10">
                    Late payments likely: {riskyReceivables.map((c) => c.name).join(", ")}
                  </Badge>
                  <div className="text-xs text-muted-foreground mt-2">
                    These customers have a late probability &gt;= 60% in this demo.
                  </div>
                </div>
              ) : (
                <div className="rounded-md border p-3">
                  <Badge variant="outline">Receivables on track</Badge>
                  <div className="text-xs text-muted-foreground mt-2">No high-risk customers flagged.</div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Smart insights */}
          <Card className="border-none shadow-none">
            <CardHeader className="pb-3">
              <CardTitle className="text-lg flex items-center gap-2">
                <Flag className="size-4" />
                Smart insights
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="rounded-md border bg-slate-50 dark:bg-slate-900/30 p-3 text-sm">
                <div className="flex items-start gap-2">
                  <CalendarClock className="size-4 text-muted-foreground mt-0.5" />
                  <div className="space-y-1">
                    {smartInsights.map((s, idx) => (
                      <p key={idx} className="text-muted-foreground leading-relaxed">
                        {s}
                      </p>
                    ))}
                  </div>
                </div>
              </div>
              <div className="text-xs text-muted-foreground">
                This is heuristic demo logic (no ML model). Replace with real predictions later.
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Receivables + Payables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="border-none shadow-none">
          <CardHeader className="pb-3">
            <CardTitle className="text-lg flex items-center gap-2">
              <Users className="size-4" />
              Receivables intelligence
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell>Customer</TableCell>
                  <TableCell>Late probability</TableCell>
                  <TableCell>Expected delay</TableCell>
                  <TableCell>Expected receive</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {lateCustomers.map((c) => {
                  const isRisky = c.probabilityLatePct >= 60;
                  return (
                    <TableRow key={c.id} className={isRisky ? "bg-red-500/5" : undefined}>
                      <TableCell className="font-medium">
                        <div className="flex items-center gap-2">
                          {isRisky ? <TrendingDown className="size-4 text-red-500" /> : <CheckCircle2 className="size-4 text-emerald-500" />}
                          {c.name}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={isRisky ? "destructive" : "outline"}
                          className={isRisky ? "bg-red-500/10 text-red-500 border-red-500/20" : undefined}
                        >
                          {c.probabilityLatePct}%
                        </Badge>
                      </TableCell>
                      <TableCell className="text-muted-foreground">{c.expectedDelayDays} days</TableCell>
                      <TableCell className="text-muted-foreground">Day {c.expectedReceiveDay}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>

            <div className="mt-3 text-xs text-muted-foreground">
              Risk highlights are computed from dummy delay probabilities.
            </div>
          </CardContent>
        </Card>

        <Card className="border-none shadow-none">
          <CardHeader className="pb-3">
            <CardTitle className="text-lg flex items-center gap-2">
              <Receipt className="size-4" />
              Payables forecast
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0 space-y-3">
            <div className="text-sm text-muted-foreground">
              Upcoming bills in the next 21 days (dummy schedule). Spikes show the biggest single due item.
            </div>
            <div className="space-y-2">
              {payablesByCategory.map((row) => {
                const max = payablesByCategory[0]?.total ?? 1;
                const pct = Math.round((row.total / max) * 100);
                const isSpike = vendorSpike?.topCategory === row.category || row.maxDueDay === vendorSpike?.day;
                return (
                  <div key={row.category} className="rounded-md border p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-medium">{row.category}</span>
                          {isSpike ? (
                            <Badge variant="secondary" className="bg-yellow-500/15 text-yellow-600 border-yellow-500/25">
                              Spike
                            </Badge>
                          ) : (
                            <Badge variant="outline">Steady</Badge>
                          )}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          Max due: Day {row.maxDueDay} ({formatCurrency(row.maxDue)})
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-sm font-semibold">{formatCurrency(row.total)}</div>
                        <div className="text-xs text-muted-foreground">{pct}% of max</div>
                      </div>
                    </div>
                    <div className="mt-2 h-2 rounded-full bg-muted overflow-hidden">
                      <div
                        className="h-full bg-blue-500/70"
                        style={{ width: `${clampPct(pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Actions + Timeline slider */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="border-none shadow-none">
          <CardHeader className="pb-3">
            <CardTitle className="text-lg flex items-center gap-2">
              <DollarSign className="size-4" />
              Action suggestions
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0 space-y-3">
            {suggestions.map((a) => {
              const checked = !!doneIds[a.id];
              const tone =
                a.tone === "high"
                  ? "bg-red-500/10 text-red-500 border-red-500/20"
                  : a.tone === "medium"
                    ? "bg-yellow-500/15 text-yellow-600 border-yellow-500/25"
                    : "bg-emerald-500/10 text-emerald-600 border-emerald-500/20";

              return (
                <div key={a.id} className="rounded-md border p-3">
                  <div className="flex items-start justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <Checkbox
                          checked={checked}
                          onCheckedChange={(v) => {
                            setDoneIds((prev) => ({ ...prev, [a.id]: !!v }));
                          }}
                          aria-label={`Mark done: ${a.label}`}
                        />
                        <div className={checked ? "line-through text-muted-foreground" : ""}>
                          <div className="font-medium">{a.label}</div>
                        </div>
                      </div>
                      <div className="text-xs text-muted-foreground">{a.detail}</div>
                      <div className="text-xs">
                        <Badge variant="outline" className={tone}>
                          {a.impactText}
                        </Badge>
                      </div>
                    </div>
                    {checked ? <CheckCircle2 className="size-5 text-emerald-500" /> : null}
                  </div>
                </div>
              );
            })}

            <Button
              variant="secondary"
              className="w-full"
              onClick={() => setDoneIds({})}
              type="button"
            >
              Reset checklist
            </Button>
          </CardContent>
        </Card>

        <Card className="border-none shadow-none">
          <CardHeader className="pb-3">
            <CardTitle className="text-lg flex items-center gap-2">
              <CalendarClock className="size-4" />
              Timeline slider
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div className="space-y-1">
                <div className="text-sm font-medium">
                  Day {selectedDay} / 45
                </div>
                <div className="text-xs text-muted-foreground">
                  Cash on this day (predicted): <span className="font-medium">{formatCurrency(selectedPoint.predictedBalance)}</span>
                </div>
              </div>
              {riskBadgeForDay(selectedPoint, demo.startingCash, demo.shortageThreshold)}
            </div>

            <div className="space-y-2">
              <input
                type="range"
                min={1}
                max={45}
                value={selectedDay}
                onChange={(e) => setSelectedDay(parseInt(e.target.value, 10))}
                className="w-full accent-blue-500"
              />
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Day 1</span>
                <span>Day 45</span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-md border p-3">
                <div className="text-xs text-muted-foreground flex items-center gap-2">
                  <ArrowUpRight className="size-4 text-emerald-500" />
                  Receivables due
                </div>
                <div className="text-sm font-semibold mt-1">{formatCurrency(selectedPoint.incomingReceivables)}</div>
              </div>
              <div className="rounded-md border p-3">
                <div className="text-xs text-muted-foreground flex items-center gap-2">
                  <ArrowDownRight className="size-4 text-red-500" />
                  Payables due
                </div>
                <div className="text-sm font-semibold mt-1">{formatCurrency(selectedPoint.outgoingPayables)}</div>
              </div>
              <div className="rounded-md border p-3">
                <div className="text-xs text-muted-foreground flex items-center gap-2">
                  {netDelta >= 0 ? <TrendingUp className="size-4 text-emerald-500" /> : <TrendingDown className="size-4 text-red-500" />}
                  Net change vs previous day
                </div>
                <div className="text-sm font-semibold mt-1">{formatDelta(netDelta)}</div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function clampPct(n: number) {
  return Math.max(6, Math.min(100, n));
}

