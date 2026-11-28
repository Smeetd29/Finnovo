"use client";

import type { UseQueryResult } from "@tanstack/react-query";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export function Page({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <main className="mx-auto w-full max-w-screen-2xl space-y-6 px-4 pb-16 pt-6 sm:px-6 lg:px-6">
      <title>{`${title} · Finovo`}</title>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="space-y-1">
          <h1 className="text-balance text-2xl font-semibold tracking-tight">{title}</h1>
          {description ? (
            <p className="max-w-2xl text-pretty text-sm text-muted-foreground">{description}</p>
          ) : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {children}
    </main>
  );
}

export function Panel({
  title,
  description,
  actions,
  className,
  children,
}: {
  title?: string;
  description?: string;
  actions?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={cn("min-w-0 rounded-xl border bg-card p-5 text-card-foreground shadow-sm", className)}>
      {title ? (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="space-y-0.5">
            <h2 className="font-semibold tracking-tight">{title}</h2>
            {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
          </div>
          {actions}
        </div>
      ) : null}
      {children}
    </section>
  );
}

/** Shows a skeleton, an error with a retry, or the loaded data. */
export function Loaded<T>({
  query,
  skeleton = "h-64",
  children,
}: {
  query: UseQueryResult<T>;
  skeleton?: string;
  children: (data: T) => React.ReactNode;
}) {
  if (query.data !== undefined) {
    // While a new filter loads, keep the old figures in place, dimmed.
    return (
      <div className={cn("transition-opacity", query.isPlaceholderData && "opacity-50")}>
        {children(query.data)}
      </div>
    );
  }
  if (query.isError) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-5 text-sm">
        <p className="text-muted-foreground">{query.error.message}</p>
        <Button variant="outline" size="sm" onClick={() => query.refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  return <Skeleton className={cn("w-full rounded-lg", skeleton)} />;
}

export function Empty({
  title,
  children,
  action,
}: {
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="grid place-items-center gap-3 rounded-lg border border-dashed px-6 py-12 text-center">
      <div className="space-y-1">
        <p className="font-medium">{title}</p>
        {children ? <p className="max-w-sm text-sm text-muted-foreground">{children}</p> : null}
      </div>
      {action}
    </div>
  );
}

/** A change against an earlier period, coloured by whether it is good news. */
export function Delta({
  value,
  goodWhen = "up",
  suffix = "vs previous period",
}: {
  value: number | null;
  goodWhen?: "up" | "down";
  suffix?: string;
}) {
  if (value === null) return <span className="text-xs text-muted-foreground">No earlier data</span>;
  const flat = Math.abs(value) < 0.05;
  const good = value > 0 === (goodWhen === "up");
  const Icon = flat ? Minus : value > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1 text-xs text-muted-foreground">
      <span
        className={cn(
          "inline-flex items-center gap-0.5 font-medium tabular-nums",
          !flat && (good ? "text-success" : "text-critical"),
        )}
      >
        <Icon className="size-3.5" aria-hidden />
        {value > 0 ? "+" : ""}
        {Math.abs(value) >= 1000 ? Math.round(value).toLocaleString() : value.toFixed(1)}%
      </span>
      {suffix}
    </span>
  );
}

export function Stat({
  label,
  value,
  icon,
  children,
  className,
}: {
  label: string;
  value: React.ReactNode;
  icon?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex min-w-0 items-start justify-between gap-2 rounded-xl border bg-card p-4 shadow-md shadow-slate-200/50 sm:p-5", className)}>
      <div className="min-w-0 space-y-1">
        <p className="text-sm font-medium text-muted-foreground">{label}</p>
        <p className="truncate text-xl font-semibold tabular-nums tracking-tight sm:text-2xl">{value}</p>
        {children}
      </div>
      {icon ? <span className="hidden shrink-0 sm:block [&_svg]:size-8 [&_svg]:stroke-[1.5]" aria-hidden>{icon}</span> : null}
    </div>
  );
}

/** A row of headline figures, one card each. */
export function StatRow({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 max-sm:[&>*:last-child:nth-child(odd)]:col-span-2 xl:grid-cols-[repeat(auto-fit,minmax(12rem,1fr))]">
      {children}
    </div>
  );
}

/** Progress toward a limit. Over the limit the bar turns critical. */
export function Meter({
  value,
  max,
  label,
  tone = "limit",
  marker,
}: {
  value: number;
  max: number;
  label: string;
  /** limit: high is bad (budgets). target: high is good (goals). */
  tone?: "limit" | "target";
  /** 0–100, e.g. how far through the month we are. */
  marker?: number;
}) {
  const pct = max > 0 ? (value / max) * 100 : 0;
  const color =
    tone === "target"
      ? pct >= 100
        ? "var(--status-good)"
        : "var(--series-1)"
      : pct > 100
        ? "var(--status-critical)"
        : pct > 85
          ? "var(--status-warning)"
          : "var(--series-1)";
  return (
    <div
      className="relative h-2 rounded-full"
      style={{ background: `color-mix(in srgb, ${color} 20%, transparent)` }}
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className="h-2 rounded-full transition-[width] duration-500"
        style={{ width: `${Math.min(100, Math.max(0, pct))}%`, background: color }}
      />
      {marker !== undefined && marker > 0 && marker < 100 ? (
        <span
          className="absolute -inset-y-1 w-0.5 rounded-full bg-foreground/50"
          style={{ left: `${marker}%` }}
          aria-hidden
        />
      ) : null}
    </div>
  );
}

const TONES = {
  neutral: "bg-secondary text-secondary-foreground",
  good: "bg-success/10 text-success",
  warning: "bg-warning/10 text-warning",
  critical: "bg-critical/10 text-critical",
  info: "bg-accent text-accent-foreground",
};

export function Tag({
  tone = "neutral",
  children,
}: {
  tone?: keyof typeof TONES;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs font-medium",
        TONES[tone],
      )}
    >
      {children}
    </span>
  );
}
