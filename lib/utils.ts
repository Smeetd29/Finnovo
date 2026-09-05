import { type ClassValue, clsx } from "clsx";
import { addDays, format, startOfDay } from "date-fns";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Display currency in USD for dashboard UI (amounts are plain numbers, not miliunits). */
export function formatCurrency(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(value);
}

/** Currency with cents (overview cards, detailed rows). */
export function formatCurrencyDetailed(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function calculatePercentageChange(current: number, previous: number): number {
  if (previous === 0) return current === 0 ? 0 : 100;
  return ((current - previous) / Math.abs(previous)) * 100;
}

export function convertAmountToMiliunits(usd: number): number {
  return Math.round(usd * 10_000);
}

export function fillMissingDays(
  activeDays: { date: Date; income: number; expenses: number }[],
  startDate: Date,
  endDate: Date,
): { date: Date; income: number; expenses: number }[] {
  const map = new Map(activeDays.map((d) => [format(d.date, "yyyy-MM-dd"), d]));
  const out: { date: Date; income: number; expenses: number }[] = [];
  let cur = startOfDay(startDate);
  const end = startOfDay(endDate);
  while (cur.getTime() <= end.getTime()) {
    const key = format(cur, "yyyy-MM-dd");
    out.push(map.get(key) ?? { date: cur, income: 0, expenses: 0 });
    cur = addDays(cur, 1);
  }
  return out;
}
