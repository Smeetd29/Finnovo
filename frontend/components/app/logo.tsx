import { cn } from "@/lib/utils";

/** A balance line that dips and recovers: what the app is for. */
export function Logo({ className, onDark }: { className?: string; onDark?: boolean }) {
  return (
    <span className={cn("flex items-center gap-2 text-lg font-semibold tracking-tight", className)}>
      <svg viewBox="0 0 28 28" className="size-7 shrink-0" aria-hidden>
        <rect width="28" height="28" rx="7.5" fill={onDark ? "#fff" : "#1a6fd8"} />
        <path
          d="M5.5 11c3 0 4 7.5 7.5 7.5S17.5 8.5 22.5 8.5"
          fill="none"
          stroke={onDark ? "#1a6fd8" : "#fff"}
          strokeWidth="2.6"
          strokeLinecap="round"
        />
        <circle cx="22" cy="8.5" r="2.3" fill="#ec4899" />
      </svg>
      <span className={onDark ? "text-white" : undefined}>Finovo</span>
    </span>
  );
}
