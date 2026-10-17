"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeftRight,
  ChartSpline,
  ClipboardList,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Newspaper,
  PackageSearch,
  PieChart,
  Settings,
  Sparkles,
  Sun,
  Tags,
  Target,
  Users,
  X,
} from "lucide-react";
import { useTheme } from "next-themes";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Logo } from "@/components/app/logo";
import { AskProvider, useAsk } from "@/components/chat/ask";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { useSession } from "@/lib/hooks";
import { cn } from "@/lib/utils";

const GROUPS = [
  {
    label: "Money",
    items: [
      { href: "/", label: "Overview", icon: LayoutDashboard },
      { href: "/cash-flow-time-machine", label: "Cash forecast", icon: ChartSpline },
      { href: "/transactions", label: "Transactions", icon: ArrowLeftRight },
      { href: "/accounts", label: "Accounts", icon: Landmark },
      { href: "/categories", label: "Budgets", icon: PieChart },
      { href: "/reports", label: "Reports", icon: ClipboardList },
      { href: "/goals", label: "Goals", icon: Target },
    ],
  },
  {
    label: "Business",
    items: [
      { href: "/market-comparison", label: "Pricing", icon: Tags },
      { href: "/vendors", label: "Stock & vendors", icon: PackageSearch },
      { href: "/customer-insights", label: "Customers", icon: Users },
      { href: "/market", label: "Market news", icon: Newspaper },
    ],
  },
];

export function Shell({ children }: { children: React.ReactNode }) {
  const session = useSession();
  const router = useRouter();
  const signedOut = session.data && !session.data.user;

  useEffect(() => {
    if (signedOut) router.replace("/login");
  }, [signedOut, router]);

  if (session.isError) {
    return (
      <div className="grid min-h-dvh place-items-center p-6 text-center">
        <div className="max-w-sm space-y-4">
          <Logo className="justify-center" />
          <p className="text-muted-foreground">{session.error.message}</p>
          <Button onClick={() => session.refetch()}>Try again</Button>
        </div>
      </div>
    );
  }
  if (!session.data?.user) {
    return (
      <div className="grid min-h-dvh place-items-center" role="status" aria-label="Loading">
        <Logo className="animate-pulse" />
      </div>
    );
  }

  return (
    <AskProvider>
      <div className="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] print:block">
        <aside className="sticky top-0 hidden h-dvh bg-rail text-white lg:block print:hidden">
          <Rail />
        </aside>
        <div className="min-w-0">
          <MobileBar />
          {children}
        </div>
      </div>
    </AskProvider>
  );
}

function Rail({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname() ?? "/";
  const user = useSession().data!.user!;
  const { open } = useAsk();
  return (
    <div className="flex h-full flex-col gap-5 overflow-y-auto px-3 py-5">
      <Link href="/" onClick={onNavigate} className="px-2.5" aria-label="Finovo overview">
        <Logo onDark />
      </Link>

      <button
        type="button"
        onClick={() => {
          onNavigate?.();
          open();
        }}
        className="flex items-center gap-2.5 rounded-lg border border-rail-line bg-white/5 px-2.5 py-2 text-left text-sm text-white transition-colors hover:bg-white/10"
      >
        <Sparkles className="size-4 text-[#6aabf1]" aria-hidden />
        <span className="flex-1">Ask Finovo</span>
        <kbd className="rounded border border-rail-line px-1.5 font-sans text-[11px] text-rail-muted">
          Ctrl K
        </kbd>
      </button>

      <nav className="flex-1 space-y-5" aria-label="Main">
        {GROUPS.map((group) => (
          <div key={group.label}>
            <p className="mb-1.5 px-2.5 text-xs font-medium text-rail-muted">{group.label}</p>
            <ul className="space-y-0.5">
              {group.items.map(({ href, label, icon: Icon }) => {
                const active = href === "/" ? pathname === "/" : pathname === href;
                return (
                  <li key={href}>
                    <Link
                      href={href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors",
                        active
                          ? "bg-white/10 font-medium text-white"
                          : "text-rail-muted hover:bg-white/5 hover:text-white",
                      )}
                    >
                      <Icon className={cn("size-4", active && "text-[#6aabf1]")} aria-hidden />
                      {label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="space-y-3 border-t border-rail-line pt-4">
        <ThemeSwitch />
        <div className="flex items-center gap-1 px-1">
          <Link
            href="/settings"
            onClick={onNavigate}
            className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg p-1.5 transition-colors hover:bg-white/5"
          >
            <span
              className="grid size-8 shrink-0 place-items-center rounded-full bg-[#1b64be] text-sm font-semibold"
              aria-hidden
            >
              {(user.display_name || "?")[0].toUpperCase()}
            </span>
            <span className="min-w-0 text-sm">
              <span className="block truncate font-medium">{user.display_name}</span>
              <span className="flex items-center gap-1 text-xs text-rail-muted">
                <Settings className="size-3" aria-hidden /> {user.is_demo ? "Demo account" : "Settings"}
              </span>
            </span>
          </Link>
          <SignOut />
        </div>
      </div>
    </div>
  );
}

function SignOut() {
  const client = useQueryClient();
  const router = useRouter();
  return (
    <button
      type="button"
      aria-label="Sign out"
      title="Sign out"
      className="rounded-lg p-2 text-rail-muted transition-colors hover:bg-white/5 hover:text-white"
      onClick={async () => {
        try {
          await api.post("auth/logout");
          client.clear(); // nothing of this account may outlive the session
          router.replace("/login");
        } catch (error) {
          toast.error((error as Error).message);
        }
      }}
    >
      <LogOut className="size-4" aria-hidden />
    </button>
  );
}

function ThemeSwitch() {
  const { theme, setTheme } = useTheme();
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return (
    <div className="grid grid-cols-3 gap-0.5 rounded-lg bg-white/5 p-0.5" role="group" aria-label="Theme">
      {(
        [
          ["light", "Light", Sun],
          ["dark", "Dark", Moon],
          ["system", "Match system", Monitor],
        ] as const
      ).map(([value, label, Icon]) => {
        const active = ready && theme === value;
        return (
          <button
            key={value}
            type="button"
            aria-label={label}
            title={label}
            aria-pressed={active}
            onClick={() => setTheme(value)}
            className={cn(
              "grid place-items-center rounded-md py-1.5 transition-colors",
              active ? "bg-white/15 text-white" : "text-rail-muted hover:text-white",
            )}
          >
            <Icon className="size-3.5" aria-hidden />
          </button>
        );
      })}
    </div>
  );
}

function MobileBar() {
  const [menu, setMenu] = useState(false);
  const { open } = useAsk();
  return (
    <header className="sticky top-0 z-40 flex items-center gap-2 bg-rail px-3 py-2.5 text-white lg:hidden print:hidden">
      <DialogPrimitive.Root open={menu} onOpenChange={setMenu}>
        <DialogPrimitive.Trigger className="rounded-lg p-2 hover:bg-white/10" aria-label="Open menu">
          <Menu className="size-5" aria-hidden />
        </DialogPrimitive.Trigger>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            className="fixed inset-y-0 left-0 z-50 w-64 bg-rail text-white data-[state=open]:animate-in data-[state=open]:slide-in-from-left"
          >
            <DialogPrimitive.Title className="sr-only">Menu</DialogPrimitive.Title>
            <DialogPrimitive.Close
              className="absolute right-3 top-4 z-10 rounded-lg p-2 hover:bg-white/10"
              aria-label="Close menu"
            >
              <X className="size-4" aria-hidden />
            </DialogPrimitive.Close>
            <Rail onNavigate={() => setMenu(false)} />
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
      <Logo onDark className="flex-1" />
      <button
        type="button"
        onClick={() => open()}
        className="rounded-lg p-2 hover:bg-white/10"
        aria-label="Ask Finovo"
      >
        <Sparkles className="size-5" aria-hidden />
      </button>
    </header>
  );
}
