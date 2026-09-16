"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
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
    <main className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <title>Sign in · Finovo</title>
      <div className="flex flex-col px-6 py-8 sm:px-12">
        <Logo />
        <div className="m-auto w-full max-w-sm space-y-7 py-10">
          <div className="space-y-1.5">
            <h1 className="text-balance text-2xl font-semibold tracking-tight">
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

      <div className="relative hidden overflow-hidden bg-rail text-white lg:flex lg:flex-col lg:justify-center">
        <div className="space-y-10 px-14">
          <p className="max-w-md text-balance text-4xl font-semibold leading-[1.15] tracking-tight">
            See the cash dip before it happens.
          </p>
          <Horizon />
          <p className="max-w-sm text-pretty text-rail-muted">
            Your real balance, carried forward by the invoices, bills and habits already on your books.
          </p>
        </div>
      </div>
    </main>
  );
}

function Horizon() {
  return (
    <svg viewBox="0 0 560 220" className="w-full max-w-xl" role="img" aria-label="A balance line that is solid up to today, then continues as a projection with a dip below the cash floor">
      <path d="M250 88C300 70 322 150 372 150S470 60 556 34V96C480 108 440 186 372 190S300 122 250 88Z" fill="#338ced" opacity=".18" />
      <path d="M0 122H560" stroke="#8b97aa" strokeWidth="1.5" strokeDasharray="6 5" opacity=".6" />
      <text x="0" y="140" fill="#aeb8c7" fontSize="12">Cash floor</text>
      <path d="M250 20V200" stroke="#3b4658" />
      <text x="250" y="14" fill="#aeb8c7" fontSize="12" textAnchor="middle">Today</text>
      <path d="M0 74C40 40 70 96 110 82S180 44 250 88" fill="none" stroke="#6aabf1" strokeWidth="3" strokeLinecap="round" />
      <path d="M250 88C300 108 322 170 372 170S470 84 556 62" fill="none" stroke="#6aabf1" strokeWidth="3" strokeDasharray="8 7" strokeLinecap="round" />
      <circle cx="372" cy="170" r="6.5" fill="#f47230" stroke="#101828" strokeWidth="3" />
    </svg>
  );
}
