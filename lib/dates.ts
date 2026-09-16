import { format, isValid, parseISO, startOfMonth, subDays } from "date-fns";

/** API dates are plain YYYY-MM-DD; parseISO reads them as local days, not UTC. */
export function day(iso: string, pattern = "MMM d"): string {
  const date = parseISO(iso);
  return isValid(date) ? format(date, pattern) : "";
}

export const isoDay = (date: Date) => format(date, "yyyy-MM-dd");

export type RangeKey = "7" | "30" | "90" | "mtd" | "365" | "custom";

export const RANGES: { value: RangeKey; label: string }[] = [
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "mtd", label: "This month" },
  { value: "90", label: "Last 90 days" },
  { value: "365", label: "Last 12 months" },
  { value: "custom", label: "Custom range" },
];

export function rangeDates(key: RangeKey): { start: string; end: string } {
  const now = new Date();
  const start = key === "mtd" ? startOfMonth(now) : subDays(now, Number(key === "custom" ? 30 : key) - 1);
  return { start: isoDay(start), end: isoDay(now) };
}
