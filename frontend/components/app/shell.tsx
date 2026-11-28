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
  Newspaper,
  PackageSearch,
  PieChart,
  Settings,
  Sparkles,
  Tags,
  Target,
  Users,
  X,
} from "lucide-react";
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

const LINKS = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/transactions", label: "Transactions", icon: ArrowLeftRight },
  { href: "/accounts", label: "Accounts", icon: Landmark },
  { href: "/categories", label: "Budgets", icon: PieChart },
  { href: "/cash-flow-time-machine", label: "Forecast", icon: ChartSpline },
  { href: "/reports", label: "Reports", icon: ClipboardList },
  { href: "/goals", label: "Goals", icon: Target },
  { href: "/customer-insights", label: "Customers", icon: Users },
  { href: "/vendors", label: "Vendors", icon: PackageSearch },
  { href: "/market-comparison", label: "Pricing", icon: Tags },
  { href: "/market", label: "Market", icon: Newspaper },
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
      <TopBar />
      {children}
    </AskProvider>
  );
}

function TopBar() {
  const pathname = usePathname() ?? "/";
  const user = useSession().data!.user!;
  const { open } = useAsk();
  return (
    <header className="sticky top-0 z-40 bg-brand text-white shadow-sm print:hidden">
      <div className="mx-auto flex h-14 max-w-screen-2xl items-center gap-2 px-3 sm:px-6 xl:gap-5">
        <NavMenu pathname={pathname} />
        <Link href="/" aria-label="Finovo overview" className="max-xl:flex-1">
          <Logo onDark />
        </Link>
        <nav className="hidden min-w-0 flex-1 items-center gap-0.5 xl:flex" aria-label="Main">
          {LINKS.map(({ href, label }) => (
            <Link
              key={href}
              href={href}
              aria-current={pathname === href ? "page" : undefined}
              className={cn(
                "shrink-0 rounded-md px-2 py-1.5 text-sm font-medium transition-colors 2xl:px-3",
                pathname === href ? "bg-white text-primary shadow-sm" : "hover:bg-white/15",
              )}
            >
              {label}
            </Link>
          ))}
        </nav>
        <button
          type="button"
          onClick={() => open()}
          title="Ask Finovo (Ctrl K)"
          className="flex shrink-0 items-center gap-1.5 rounded-md border border-white/30 bg-white/10 px-3 py-1.5 text-sm font-medium transition-colors hover:bg-white/20"
        >
          <Sparkles className="size-4" aria-hidden /> Ask AI
        </button>
        <Link
          href="/settings"
          aria-label="Settings"
          title={`${user.display_name}: settings`}
          className="grid size-9 shrink-0 place-items-center rounded-full border border-white/30 bg-white/15 text-sm font-semibold ring-2 ring-white/20 transition-colors hover:bg-white/25"
        >
          {(user.display_name || "?")[0].toUpperCase()}
        </Link>
        <SignOut />
      </div>
    </header>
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
      className="rounded-lg p-2 transition-colors hover:bg-white/15"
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

/** The same links as the bar, for screens too narrow to show them in a row. */
function NavMenu({ pathname }: { pathname: string }) {
  const [shown, setShown] = useState(false);
  return (
    <DialogPrimitive.Root open={shown} onOpenChange={setShown}>
      <DialogPrimitive.Trigger className="rounded-lg p-2 hover:bg-white/15 xl:hidden" aria-label="Open menu">
        <Menu className="size-5" aria-hidden />
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-slate-900/40 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed inset-y-0 left-0 z-50 w-72 overflow-y-auto bg-card shadow-xl data-[state=open]:animate-in data-[state=open]:slide-in-from-left"
        >
          <div className="flex h-14 items-center justify-between bg-brand px-4 text-white">
            <DialogPrimitive.Title className="sr-only">Menu</DialogPrimitive.Title>
            <Logo onDark />
            <DialogPrimitive.Close className="rounded-lg p-2 hover:bg-white/15" aria-label="Close menu">
              <X className="size-4" aria-hidden />
            </DialogPrimitive.Close>
          </div>
          <nav className="space-y-0.5 p-3" aria-label="Main">
            {[...LINKS, { href: "/chat", label: "AI assistant", icon: Sparkles }, { href: "/settings", label: "Settings", icon: Settings }].map(({ href, label, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                onClick={() => setShown(false)}
                aria-current={pathname === href ? "page" : undefined}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                  pathname === href ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <Icon className="size-4" aria-hidden /> {label}
              </Link>
            ))}
          </nav>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
