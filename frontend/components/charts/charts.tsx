"use client";

import { format, parseISO, startOfWeek } from "date-fns";
import { useMemo } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { day } from "@/lib/dates";
import { useMoney } from "@/lib/hooks";
import type { Day, Forecast, ForecastPoint } from "@/lib/types";

const AXIS = { tickLine: false, axisLine: false } as const;
const GRID = <CartesianGrid stroke="var(--grid)" strokeDasharray="3 3" vertical={false} />;

export function Legend({ items }: { items: { label: string; color: string; shape?: "bar" | "line" | "dash" }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {items.map(({ label, color, shape = "bar" }) => (
        <li key={label} className="flex items-center gap-1.5">
          <svg width={shape === "bar" ? 10 : 16} height="10" aria-hidden>
            {shape === "bar" ? (
              <rect width="10" height="10" rx="2.5" fill={color} />
            ) : (
              <line x1="0" x2="16" y1="5" y2="5" stroke={color} strokeWidth="2" strokeDasharray={shape === "dash" ? "5 3" : undefined} />
            )}
          </svg>
          {label}
        </li>
      ))}
    </ul>
  );
}

export function TipBox({
  title,
  rows,
  children,
}: {
  title: string;
  rows: { label: string; value: string; color?: string }[];
  children?: React.ReactNode;
}) {
  return (
    <div className="min-w-40 rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg">
      <p className="mb-1 text-muted-foreground">{title}</p>
      {rows.map((r) => (
        <p key={r.label} className="flex items-center gap-1.5 leading-5">
          {r.color ? <span className="h-0.5 w-3 rounded-full" style={{ background: r.color }} aria-hidden /> : null}
          <span className="font-semibold tabular-nums">{r.value}</span>
          <span className="text-muted-foreground">{r.label}</span>
        </p>
      ))}
      {children}
    </div>
  );
}

/** Long ranges are easier to read by week than by day. */
export function useBuckets(days: Day[], monthly = false) {
  const weekly = !monthly && days.length > 42;
  const data = useMemo(() => {
    if (!weekly) return days;
    const weeks = new Map<string, Day>();
    for (const d of days) {
      const key = format(startOfWeek(parseISO(d.date), { weekStartsOn: 1 }), "yyyy-MM-dd");
      const week = weeks.get(key) ?? { date: key, income: 0, expenses: 0 };
      week.income += d.income;
      week.expenses += d.expenses;
      weeks.set(key, week);
    }
    return [...weeks.values()];
  }, [days, weekly]);
  return { data, title: (date: string) => (weekly ? `Week of ${day(date, "MMM d, yyyy")}` : day(date, monthly ? "MMMM yyyy" : "EEE, MMM d")) };
}

/** Income and spending as two soft areas over the period. */
export function ActivityChart({ days, className }: { days: Day[]; className: string }) {
  const money = useMoney();
  const { data, title } = useBuckets(days);
  const series = [
    { key: "income", label: "Income", color: "var(--series-1)" },
    { key: "expenses", label: "Spending", color: "var(--series-2)" },
  ] as const;
  return (
    <div className="space-y-3">
      <Legend items={series.map(({ label, color }) => ({ label, color }))} />
      <div className={className}>
        <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 20, left: 0, bottom: 0 }}>
          <defs>
            {series.map(({ key, color }) => (
              <linearGradient key={key} id={`fill-${key}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={color} stopOpacity={0.35} />
                <stop offset="95%" stopColor={color} stopOpacity={0.02} />
              </linearGradient>
            ))}
          </defs>
          {GRID}
          <XAxis dataKey="date" {...AXIS} tickMargin={8} tickFormatter={(v) => day(v)} minTickGap={32} />
          <YAxis {...AXIS} width={68} tickFormatter={money.compact} />
          <Tooltip
            cursor={{ stroke: "var(--axis)", strokeWidth: 1 }}
            content={({ active, payload }) => {
              const row = active ? (payload?.[0]?.payload as Day | undefined) : undefined;
              return row ? (
                <TipBox title={title(row.date)} rows={series.map(({ key, label, color }) => ({ label: label.toLowerCase(), value: money.exact(row[key]), color }))} />
              ) : null;
            }}
          />
          {series.map(({ key, color }) => (
            <Area key={key} type="monotone" dataKey={key} stroke={color} strokeWidth={2} fill={`url(#fill-${key})`} fillOpacity={1} isAnimationActive={false} />
          ))}
        </AreaChart>
      </ResponsiveContainer>
      </div>
    </div>
  );
}

/** What was left each day or week. */
export function NetChart({ days, height = 180 }: { days: Day[]; height?: number }) {
  const money = useMoney();
  const { data, title } = useBuckets(days);
  const rows = data.map((d) => ({ date: d.date, net: d.income - d.expenses }));
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={rows} margin={{ top: 8, right: 20, left: 0, bottom: 0 }}>
        {GRID}
        <XAxis dataKey="date" {...AXIS} tickMargin={8} tickFormatter={(v) => day(v)} minTickGap={32} />
        <YAxis {...AXIS} width={68} tickFormatter={money.compact} />
        <ReferenceLine y={0} stroke="var(--axis)" />
        <Tooltip
          cursor={{ stroke: "var(--axis)", strokeWidth: 1 }}
          content={({ active, payload }) => {
            const row = active ? (payload?.[0]?.payload as (typeof rows)[number] | undefined) : undefined;
            return row ? <TipBox title={title(row.date)} rows={[{ label: "net", value: money.exact(row.net), color: "#0ea5e9" }]} /> : null;
          }}
        />
        <Line type="monotone" dataKey="net" stroke="#0ea5e9" strokeWidth={2.5} dot={false} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  );
}

const SLICES = ["#1d4ed8", "#0ea5e9", "#ec4899", "#f97316", "#8b5cf6"];
const OTHER = "#94a3b8";

/** Share of spending. The list beside it carries every name and figure. */
export function SpendingDonut({ rows, format: show }: { rows: { name: string; spent: number; share_pct: number }[]; format: (n: number) => string }) {
  const color = (i: number) => SLICES[i] ?? OTHER;
  return (
    <div className="grid items-center gap-5 sm:grid-cols-2 lg:grid-cols-1 2xl:grid-cols-2">
      <ResponsiveContainer width="100%" height={300}>
        <PieChart>
          <Pie data={rows} dataKey="spent" nameKey="name" innerRadius="56%" outerRadius="92%" paddingAngle={2} stroke="none" isAnimationActive={false}>
            {rows.map((r, i) => (
              <Cell key={r.name} fill={color(i)} />
            ))}
          </Pie>
          <Tooltip
            content={({ active, payload }) => {
              const row = active ? (payload?.[0]?.payload as (typeof rows)[number] | undefined) : undefined;
              return row ? <TipBox title={row.name} rows={[{ label: `${row.share_pct.toFixed(0)}% of spending`, value: show(row.spent) }]} /> : null;
            }}
          />
        </PieChart>
      </ResponsiveContainer>
      <ul className="space-y-2 text-sm">
        {rows.map((r, i) => (
          <li key={r.name} className="flex items-center gap-2.5 rounded-lg border px-3 py-2.5">
            <span className="size-3 shrink-0 rounded-full" style={{ background: color(i) }} aria-hidden />
            <span className="min-w-0 flex-1 truncate font-medium">{r.name}</span>
            <span className="shrink-0 font-semibold tabular-nums">{r.share_pct.toFixed(0)}%</span>
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{show(r.spent)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Income beside spending for day, week or month buckets. */
export function FlowChart({ days, monthly = false, height = 250 }: { days: Day[]; monthly?: boolean; height?: number }) {
  const money = useMoney();
  const { data, title } = useBuckets(days, monthly);

  return (
    <div className="space-y-3">
      <Legend
        items={[
          { label: monthly ? "Income (left)" : "Income", color: "var(--series-1)" },
          { label: monthly ? "Spending (right)" : "Spending", color: "var(--series-2)" },
        ]}
      />
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={data} barGap={2} barCategoryGap="22%" margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
          {GRID}
          <XAxis dataKey="date" {...AXIS} tickMargin={8} tickFormatter={(v) => day(v, monthly ? "MMM yy" : "MMM d")} minTickGap={28} />
          <YAxis {...AXIS} width={68} tickFormatter={money.compact} />
          <Tooltip
            cursor={{ fill: "var(--grid)", opacity: 0.5 }}
            content={({ active, payload }) => {
              const row = active ? (payload?.[0]?.payload as Day | undefined) : undefined;
              return row ? (
                <TipBox
                  title={title(row.date)}
                  rows={[
                    { label: "income", value: money.exact(row.income), color: "var(--series-1)" },
                    { label: "spending", value: money.exact(row.expenses), color: "var(--series-2)" },
                    ...(monthly ? [{ label: "net", value: money.exact(row.income - row.expenses) }] : []),
                  ]}
                />
              ) : null;
            }}
          />
          <Bar dataKey="income" fill="var(--series-1)" radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
          <Bar dataKey="expenses" fill="var(--series-2)" radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Round-number gridlines that contain the whole range. */
function roundTicks(low: number, high: number) {
  const rough = (high - low || Math.abs(high) || 100) / 4;
  const unit = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 2.5, 5].find((m) => m * unit >= rough) ?? 10) * unit;
  const first = Math.floor(low / step);
  const last = Math.max(Math.ceil(high / step), first + 1);
  return Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step);
}

type RibbonRow = {
  date: string;
  actual?: number;
  projected?: number;
  band?: [number, number];
  scenario?: number;
  point?: ForecastPoint;
};

/** The last month's real balance running straight into the projection. */
export function CashRibbon({
  forecast,
  height = 260,
  onPick,
  picked,
}: {
  forecast: Forecast;
  height?: number;
  onPick?: (date: string) => void;
  picked?: string;
}) {
  const money = useMoney();
  const { history, points, scenario, today, threshold, lowest } = forecast;
  const data = useMemo<RibbonRow[]>(() => {
    const now = history[history.length - 1].balance;
    return [
      ...history.slice(0, -1).map((h) => ({ date: h.date, actual: h.balance })),
      { date: today, actual: now, projected: now, band: [now, now], scenario: scenario ? now : undefined },
      ...points.map((p, i) => ({
        date: p.date,
        projected: p.balance,
        band: [p.low, p.high] as [number, number],
        scenario: scenario?.points[i].balance,
        point: p,
      })),
    ];
  }, [history, points, scenario, today]);

  const values = data.flatMap((d) => [d.actual, d.scenario, ...(d.band ?? [])]).filter((v): v is number => v !== undefined);
  const low = Math.min(...values, threshold);
  const high = Math.max(...values, threshold);
  const ticks = roundTicks(low, high);

  return (
    <div className="space-y-3">
      <Legend
        items={[
          { label: "Actual", color: "var(--series-1)", shape: "line" },
          { label: "Projected", color: "var(--series-1)", shape: "dash" },
          { label: "Likely range (80%)", color: "color-mix(in srgb, var(--series-1) 22%, transparent)" },
          { label: `Cash floor ${money.compact(threshold)}`, color: "hsl(var(--muted-foreground))", shape: "dash" },
          ...(scenario ? [{ label: "With your changes", color: "var(--series-3)", shape: "line" as const }] : []),
        ]}
      />
      <ResponsiveContainer width="100%" height={height}>
        <ComposedChart
          data={data}
          margin={{ top: 24, right: 28, left: 0, bottom: 0 }}
          onClick={(state) => {
            const date = state?.activeLabel as string | undefined;
            if (onPick && date && date > today) onPick(date);
          }}
          style={onPick ? { cursor: "pointer" } : undefined}
        >
          {GRID}
          <XAxis dataKey="date" {...AXIS} tickMargin={8} tickFormatter={(v) => day(v)} minTickGap={36} />
          <YAxis {...AXIS} width={68} tickFormatter={money.compact} domain={[ticks[0], ticks[ticks.length - 1]]} ticks={ticks} interval={0} />
          <Tooltip
            cursor={{ stroke: "var(--axis)", strokeWidth: 1 }}
            content={({ active, payload }) => {
              const row = active ? (payload?.[0]?.payload as RibbonRow | undefined) : undefined;
              if (!row) return null;
              const rows = [
                {
                  label: row.date > today ? "projected" : "actual",
                  value: money.whole(row.projected ?? row.actual ?? 0),
                  color: "var(--series-1)",
                },
              ];
              if (row.scenario !== undefined && row.date > today) {
                rows.push({ label: "with changes", value: money.whole(row.scenario), color: "var(--series-3)" });
              }
              return (
                <TipBox title={day(row.date, "EEE, MMM d")} rows={rows}>
                  {row.point ? (
                    <>
                      <p className="leading-5 text-muted-foreground">
                        Likely {money.whole(row.point.low)} to {money.whole(row.point.high)}
                      </p>
                      {row.point.events.length ? (
                        <ul className="mt-1 border-t pt-1">
                          {row.point.events.slice(0, 4).map((e, i) => (
                            <li key={i} className="flex justify-between gap-4 leading-5">
                              <span className="text-muted-foreground">{e.label}</span>
                              <span className="tabular-nums">{money.signed(e.amount)}</span>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </>
                  ) : null}
                </TipBox>
              );
            }}
          />
          <Area dataKey="band" stroke="none" fill="var(--series-1)" fillOpacity={0.13} isAnimationActive={false} activeDot={false} />
          <ReferenceLine
            y={threshold}
            stroke="hsl(var(--muted-foreground))"
            strokeWidth={1.5}
            strokeDasharray="6 4"
          />
          <ReferenceLine
            x={today}
            stroke="var(--axis)"
            label={{ value: "Today", position: "top", fontSize: 15, fill: "hsl(var(--muted-foreground))" }}
          />
          {picked ? <ReferenceLine x={picked} stroke="hsl(var(--foreground))" strokeWidth={1} /> : null}
          <Line dataKey="actual" stroke="var(--series-1)" strokeWidth={2} dot={false} isAnimationActive={false} />
          <Line dataKey="projected" stroke="var(--series-1)" strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
          {scenario ? <Line dataKey="scenario" stroke="var(--series-3)" strokeWidth={2} dot={false} isAnimationActive={false} /> : null}
          <ReferenceDot
            x={lowest.date}
            y={lowest.balance}
            r={5}
            fill={lowest.balance < threshold ? "var(--status-critical)" : "var(--series-1)"}
            stroke="hsl(var(--card))"
            strokeWidth={2}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

/** One measure across ordered categories; a single hue, the peak emphasised. */
export function ColumnChart<T extends object>({
  data,
  x,
  y,
  unit,
  xLabel,
  highlight,
  height = 240,
}: {
  data: T[];
  x: keyof T & string;
  y: keyof T & string;
  unit: string;
  xLabel?: (value: never) => string;
  highlight?: (row: T) => boolean;
  height?: number;
}) {
  const name = (v: unknown) => (xLabel ? xLabel(v as never) : String(v));
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 4, right: 0, left: 0, bottom: 0 }} barCategoryGap="18%">
        {GRID}
        <XAxis dataKey={x} {...AXIS} tickMargin={8} tickFormatter={name} minTickGap={14} />
        <YAxis {...AXIS} width={48} allowDecimals={false} />
        <Tooltip
          cursor={{ fill: "var(--grid)", opacity: 0.5 }}
          content={({ active, payload }) => {
            const row = active ? (payload?.[0]?.payload as T | undefined) : undefined;
            return row ? (
              <TipBox title={name(row[x])} rows={[{ label: unit, value: Number(row[y]).toLocaleString() }]} />
            ) : null;
          }}
        />
        <Bar
          dataKey={y}
          maxBarSize={24}
          isAnimationActive={false}
          shape={(props: { x?: number; y?: number; width?: number; height?: number; payload?: T }) => {
            const { x: left = 0, y: top = 0, width = 0, height: tall = 0, payload } = props;
            const r = Math.min(4, tall, width / 2);
            const strong = !highlight || (payload && highlight(payload));
            return (
              <path
                d={`M${left},${top + tall}V${top + r}q0,${-r} ${r},${-r}h${width - 2 * r}q${r},0 ${r},${r}V${top + tall}Z`}
                fill="var(--series-1)"
                fillOpacity={strong ? 1 : 0.45}
              />
            );
          }}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Ranked horizontal bars with the figure printed beside each one. */
export function RankedBars({
  rows,
  format: show,
}: {
  rows: { key: string; label: React.ReactNode; value: number; note?: React.ReactNode }[];
  format: (n: number) => string;
}) {
  const max = Math.max(...rows.map((r) => r.value), 0) || 1;
  return (
    <ul className="space-y-3.5">
      {rows.map((r) => (
        <li key={r.key} className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate">{r.label}</span>
            <span className="flex shrink-0 items-baseline gap-2.5">
              {r.note}
              <span className="font-medium tabular-nums">{show(r.value)}</span>
            </span>
          </div>
          <div
            className="h-2 rounded-r-[4px]"
            style={{ width: `${Math.max(1, (r.value / max) * 100)}%`, background: "var(--series-1)" }}
          />
        </li>
      ))}
    </ul>
  );
}

export function Sparkline({ values }: { values: number[] }) {
  return (
    <div aria-hidden>
      <ResponsiveContainer width="100%" height={44}>
        <LineChart data={values.map((v, i) => ({ i, v }))} margin={{ top: 4, bottom: 4, left: 2, right: 2 }}>
          <YAxis hide domain={["dataMin", "dataMax"]} />
          <Line dataKey="v" stroke="var(--series-1)" strokeWidth={2} dot={false} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
