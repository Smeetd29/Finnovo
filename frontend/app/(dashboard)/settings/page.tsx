"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Download, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { Choice, ConfirmDialog, Field, RecordDialog } from "@/components/app/form";
import { Loaded, Page, Panel } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { type Session, useApi, useChange, useSession } from "@/lib/hooks";
import type { Memory, User } from "@/lib/types";

const CURRENCIES = {
  USD: "US dollar", EUR: "Euro", GBP: "British pound", INR: "Indian rupee", CAD: "Canadian dollar",
  AUD: "Australian dollar", JPY: "Japanese yen", SGD: "Singapore dollar", AED: "UAE dirham",
};

export default function SettingsPage() {
  const user = useSession().data!.user!;
  return (
    <Page title="Settings">
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Preferences user={user} />
        <div className="space-y-6">
          <Memories />
          {user.is_demo ? <ResetDemo /> : <AccountControls />}
        </div>
      </div>
    </Page>
  );
}

function Preferences({ user }: { user: User }) {
  const client = useQueryClient();
  const [form, setForm] = useState({
    display_name: user.display_name,
    currency: user.currency,
    timezone: user.timezone,
    low_cash_threshold: String(user.low_cash_threshold),
  });
  const set = (change: Partial<typeof form>) => setForm((f) => ({ ...f, ...change }));
  const zones = useMemo(() => {
    const all = Intl.supportedValuesOf("timeZone");
    return (all.includes(user.timezone) ? all : [user.timezone, ...all]).map((z) => ({ value: z, label: z.replaceAll("_", " ") }));
  }, [user.timezone]);
  const save = useChange(() => api.patch<User>("profile", form), {
    success: "Settings saved",
    quiet: true,
    onDone: (next) => client.setQueryData<Session>(["session"], (s) => s && { ...s, user: next }),
  });
  const errors = save.error?.fields ?? {};
  return (
    <Panel title="Preferences" description={user.email || "Demo account"}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        <Field label="Display name" error={errors.display_name}>
          {(p) => <Input {...p} maxLength={80} value={form.display_name} onChange={(e) => set({ display_name: e.target.value })} />}
        </Field>
        <Field label="Currency" hint="Changes how amounts are shown. It doesn't convert them." error={errors.currency}>
          {(p) => (
            <Choice {...p} value={form.currency} onChange={(currency) => set({ currency })} options={Object.entries(CURRENCIES).map(([value, name]) => ({ value, label: `${value} · ${name}` }))} />
          )}
        </Field>
        <Field label="Time zone" hint="Decides when your day starts and how order times are grouped." error={errors.timezone}>
          {(p) => <Choice {...p} value={form.timezone} onChange={(timezone) => set({ timezone })} options={zones} />}
        </Field>
        <Field label="Cash floor" hint="You're warned when the forecast drops below this." error={errors.low_cash_threshold}>
          {(p) => <Input {...p} type="number" step="0.01" required value={form.low_cash_threshold} onChange={(e) => set({ low_cash_threshold: e.target.value })} />}
        </Field>
        {save.error && !Object.keys(errors).length ? <p role="alert" className="text-sm text-critical">{save.error.message}</p> : null}
        <Button type="submit" disabled={save.isPending}>
          Save settings
        </Button>
      </form>
    </Panel>
  );
}

function Memories() {
  const memories = useApi<Memory[]>("assistant/memories");
  const forget = useChange((id: number) => api.delete(`assistant/memories/${id}`), { success: "Forgotten" });
  return (
    <Panel title="What the assistant remembers" description="Facts it saved from your chats and uses in new ones.">
      <Loaded query={memories} skeleton="h-20">
        {(rows) =>
          rows.length ? (
            <ul className="divide-y">
              {rows.map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  {m.text}
                  <Button variant="ghost" size="icon" aria-label={`Forget: ${m.text}`} disabled={forget.isPending} onClick={() => forget.mutate(m.id)}>
                    <X aria-hidden />
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Nothing yet. Tell it something like “I pay suppliers on Fridays”.</p>
          )
        }
      </Loaded>
    </Panel>
  );
}

function ResetDemo() {
  const [asking, setAsking] = useState(false);
  const reset = useChange(() => api.post("sample-data"), { success: "Demo data reset", onDone: () => setAsking(false) });
  return (
    <Panel title="Demo data" description="Put everything back the way it started.">
      <Button variant="outline" onClick={() => setAsking(true)}>
        Reset demo data
      </Button>
      <ConfirmDialog open={asking} title="Reset demo data?" action="Reset" busy={reset.isPending} onConfirm={() => reset.mutate(undefined)} onClose={() => setAsking(false)}>
        Everything you added or changed in this demo account is replaced. Chats are kept.
      </ConfirmDialog>
    </Panel>
  );
}

function AccountControls() {
  const client = useQueryClient();
  const router = useRouter();
  const demoEnabled = useSession().data?.demo_enabled ?? true;
  const [dialog, setDialog] = useState<"password" | "clear" | "delete" | null>(null);
  const close = () => setDialog(null);
  const password = useChange((values: Record<string, string>) => api.post("auth/password", values), {
    quiet: true, refresh: false, success: "Password changed", onDone: close,
  });
  const clear = useChange(() => api.post("account-data/clear"), {
    success: "Financial data cleared", onDone: close,
  });
  const remove = useChange((values: Record<string, string>) => api.post("auth/delete-account", values), {
    quiet: true,
    refresh: false,
    onDone: () => {
      client.clear();
      client.setQueryData<Session>(["session"], { user: null, demo_enabled: demoEnabled });
      router.replace("/login");
    },
  });

  return (
    <Panel title="Account and data">
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => { password.reset(); setDialog("password"); }}>
            Change password
          </Button>
          <Button variant="outline" asChild>
            <a href="/api/account-data/export" download><Download aria-hidden /> Export everything</a>
          </Button>
        </div>
        <div className="flex flex-wrap gap-2 border-t pt-4">
          <Button variant="outline" onClick={() => setDialog("clear")}>Clear my data</Button>
          <Button variant="destructive" onClick={() => { remove.reset(); setDialog("delete"); }}>
            Delete account
          </Button>
        </div>
      </div>
      <RecordDialog
        open={dialog === "password"}
        onClose={close}
        title="Change password"
        fields={[
          { name: "current_password", label: "Current password", type: "password", autoComplete: "current-password" },
          { name: "new_password", label: "New password", type: "password", autoComplete: "new-password" },
        ]}
        initial={{}}
        submitLabel="Change password"
        error={password.error}
        busy={password.isPending}
        onSubmit={password.mutate}
      />
      <ConfirmDialog
        open={dialog === "clear"}
        onClose={close}
        title="Clear your financial data?"
        action="Clear my data"
        busy={clear.isPending}
        onConfirm={() => clear.mutate(undefined)}
      >
        This permanently removes your financial records and receipts, including sample data. You’ll keep your account, settings, and conversations.
      </ConfirmDialog>
      <RecordDialog
        open={dialog === "delete"}
        onClose={close}
        title="Delete your account?"
        description="This permanently removes your account, financial records, receipts, chats, and memories."
        fields={[{ name: "password", label: "Password", type: "password", autoComplete: "current-password" }]}
        initial={{}}
        submitLabel="Delete account"
        error={remove.error}
        busy={remove.isPending}
        onSubmit={remove.mutate}
      />
    </Panel>
  );
}
