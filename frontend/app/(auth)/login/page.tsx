"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChartSpline, PieChart, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Field } from "@/components/app/form";
import { Logo } from "@/components/app/logo";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, type ApiError } from "@/lib/api";
import { type Session, useSession } from "@/lib/hooks";
import type { User } from "@/lib/types";

const POINTS = [
  { icon: ChartSpline, title: "Cash forecast", text: "Your balance carried forward by the invoices and bills on your books." },
  { icon: PieChart, title: "Budgets and reports", text: "See where the money went each month, and what is left to spend." },
  { icon: Sparkles, title: "Ask your books", text: "Get answers from your own figures. You approve every change." },
];

export default function LoginPage() {
  const [mode, setMode] = useState<"in" | "up">("in");
  const [form, setForm] = useState({ display_name: "", email: "", password: "" });
  const [sample, setSample] = useState(true);
  const session = useSession();
  const client = useQueryClient();
  const router = useRouter();
  const signedIn = Boolean(session.data?.user);

  useEffect(() => {
    if (signedIn) router.replace("/");
  }, [signedIn, router]);

  const enter = useMutation<{ user: User }, ApiError, "login" | "register" | "demo">({
    mutationFn: async (path) => {
      // The session call sets the CSRF cookie these requests need.
      if (!session.data) await session.refetch({ throwOnError: true });
      const body = {
        login: { email: form.email, password: form.password },
        register: { ...form, sample_data: sample },
        demo: {},
      }[path];
      return api.post(`auth/${path}`, body);
    },
    onSuccess: ({ user }) => {
      client.clear();
      client.setQueryData<Session>(["session"], { user, demo_enabled: true });
      router.replace("/");
    },
  });

  const up = mode === "up";
  const fields = enter.error?.fields ?? {};
  const general = enter.error && !Object.keys(fields).length ? enter.error.message : session.error?.message;
  const set = (name: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [name]: e.target.value }));

  return (
    <main className="grid min-h-dvh lg:grid-cols-[minmax(26rem,2fr)_minmax(0,3fr)]">
      <title>Sign in · Finovo</title>
      <div className="flex flex-col px-6 py-8 sm:px-12">
        <Logo />
        <div className="m-auto w-full max-w-md space-y-7 py-10 [&_button]:h-11 [&_input]:h-11 [&_p_button]:h-auto [&_[role=checkbox]]:h-4">
          <div className="space-y-1.5">
            <h1 className="text-balance text-3xl font-semibold tracking-tight">
              {up ? "Create your account" : "Sign in to Finovo"}
            </h1>
            <p className="text-sm text-muted-foreground">
              {up ? "Your books stay private to you." : "Pick up where your books left off."}
            </p>
          </div>

          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              enter.mutate(up ? "register" : "login");
            }}
          >
            {up ? (
              <Field label="Your name" error={fields.display_name}>
                {(p) => <Input {...p} autoComplete="name" value={form.display_name} onChange={set("display_name")} />}
              </Field>
            ) : null}
            <Field label="Email" error={fields.email}>
              {(p) => <Input {...p} type="email" autoComplete="email" required value={form.email} onChange={set("email")} />}
            </Field>
            <Field label="Password" error={fields.password} hint={up ? "At least 8 characters." : undefined}>
              {(p) => (
                <Input
                  {...p}
                  type="password"
                  autoComplete={up ? "new-password" : "current-password"}
                  required
                  value={form.password}
                  onChange={set("password")}
                />
              )}
            </Field>
            {up ? (
              <div className="flex items-center gap-2">
                <Checkbox id="sample" checked={sample} onCheckedChange={(v) => setSample(v === true)} />
                <Label htmlFor="sample" className="font-normal">
                  Start with sample data
                </Label>
              </div>
            ) : null}
            {general ? (
              <p role="alert" className="text-sm text-critical">
                {general}
              </p>
            ) : null}
            <Button type="submit" className="w-full" disabled={enter.isPending}>
              {up ? "Create account" : "Sign in"}
            </Button>
          </form>

          {session.data?.demo_enabled !== false ? (
            <Button variant="outline" className="w-full" disabled={enter.isPending} onClick={() => enter.mutate("demo")}>
              {enter.isPending && enter.variables === "demo" ? "Setting up the demo" : "Explore with a demo account"}
            </Button>
          ) : null}

          <p className="text-sm text-muted-foreground">
            {up ? "Already have an account?" : "New here?"}{" "}
            <button
              type="button"
              className="font-medium text-primary hover:underline"
              onClick={() => {
                enter.reset();
                setMode(up ? "in" : "up");
              }}
            >
              {up ? "Sign in" : "Create an account"}
            </button>
          </p>
        </div>
      </div>

      <div className="relative hidden overflow-hidden bg-brand text-white lg:sticky lg:top-0 lg:block lg:h-dvh">
        <div className="flex h-full flex-col justify-between gap-6 p-10 2xl:p-16">
          <p className="text-balance text-4xl font-semibold leading-[1.1] 2xl:text-6xl tracking-tight">
            See the cash dip before it happens.
          </p>
          <Horizon />
          <ul className="grid gap-4 xl:grid-cols-3">
            {POINTS.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex gap-3 rounded-xl border border-white/20 bg-white/10 p-4 xl:block xl:space-y-1.5">
                <Icon className="size-6 shrink-0" aria-hidden />
                <div className="space-y-1">
                  <p className="font-semibold">{title}</p>
                  <p className="text-pretty text-sm">{text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </main>
  );
}

function Horizon() {
  return (
    <svg viewBox="0 0 560 220" className="min-h-0 w-full flex-1 basis-0" role="img" aria-label="A balance line that is solid up to today, then continues as a projection with a dip below the cash floor">
      <path d="M250 88C300 70 322 150 372 150S470 60 556 34V96C480 108 440 186 372 190S300 122 250 88Z" fill="#fff" opacity=".16" />
      <path d="M0 122H560" stroke="#fff" strokeWidth="1.5" strokeDasharray="6 5" opacity=".6" />
      <text x="0" y="140" fill="#fff" fontSize="12">Cash floor</text>
      <path d="M250 20V200" stroke="#fff" opacity=".4" />
      <text x="250" y="14" fill="#fff" fontSize="12" textAnchor="middle">Today</text>
      <path d="M0 74C40 40 70 96 110 82S180 44 250 88" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
      <path d="M250 88C300 108 322 170 372 170S470 84 556 62" fill="none" stroke="#fff" strokeWidth="3" strokeDasharray="8 7" strokeLinecap="round" />
      <circle cx="372" cy="170" r="6.5" fill="#ec4899" stroke="#fff" strokeWidth="3" />
    </svg>
  );
}
