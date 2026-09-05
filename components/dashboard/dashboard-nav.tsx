"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

const items: { label: string; href: string; match: (p: string) => boolean }[] = [
  { label: "Overview", href: "/", match: (p) => p === "/" },
  { label: "Transactions", href: "/transactions", match: (p) => p.startsWith("/transactions") },
  { label: "Accounts", href: "/accounts", match: (p) => p.startsWith("/accounts") },
  { label: "Categories", href: "/categories", match: (p) => p.startsWith("/categories") },
  {
    label: "Customer insights",
    href: "/customer-insights",
    match: (p) => p.startsWith("/customer-insights"),
  },
  { label: "Vendors", href: "/vendors", match: (p) => p.startsWith("/vendors") },
  { label: "Goals", href: "/goals", match: (p) => p.startsWith("/goals") },
  { label: "Market & news", href: "/market", match: (p) => p === "/market" },
  { label: "AI Assistant", href: "/chat", match: (p) => p.startsWith("/chat") },
  { label: "Settings", href: "/settings", match: (p) => p.startsWith("/settings") },
];

export function DashboardNav() {
  const pathname = usePathname() ?? "/";

  return (
    <header className="sticky top-0 z-50 border-b border-white/10 bg-gradient-to-r from-[#1a6fd8] via-[#1e74e0] to-[#1565c8] text-white shadow-sm">
      <div className="mx-auto flex h-14 max-w-screen-2xl items-center justify-between gap-4 px-4 lg:px-6">
        <div className="flex min-w-0 flex-1 items-center gap-6 lg:gap-10">
          <Link
            href="/"
            className="shrink-0 text-lg font-semibold tracking-tight text-white"
          >
            Finance
          </Link>
          <nav className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto pb-0.5 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {items.map(({ label, href, match }) => {
              const active = match(pathname);
              return (
                <Link
                  key={label}
                  href={href}
                  className={cn(
                    "shrink-0 rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                    active
                      ? "bg-white/15 text-white"
                      : "text-white/85 hover:bg-white/10 hover:text-white",
                  )}
                >
                  {label}
                </Link>
              );
            })}
          </nav>
        </div>
        <Link
          href="/settings"
          className="size-9 shrink-0 rounded-full border border-white/25 bg-white/10 ring-2 ring-white/20"
          aria-label="Settings"
        />
      </div>
    </header>
  );
}
