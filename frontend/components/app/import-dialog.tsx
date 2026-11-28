"use client";

import { useState } from "react";

import { Choice, Field, type Option } from "@/components/app/form";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { useChange } from "@/lib/hooks";

type Result = {
  imported: number;
  duplicates: number;
  error_count: number;
  errors: { line: number; problem: string }[];
};

export function ImportDialog({
  open, onClose, accounts, resource,
}: {
  open: boolean;
  onClose: () => void;
  accounts?: Option[];
  resource: "transactions" | "orders";
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Import {resource}</DialogTitle>
          <DialogDescription>
            {resource === "orders"
              ? "Use the columns placed_at, customer and amount. Channel defaults to Direct. Use YYYY-MM-DD or YYYY-MM-DD HH:MM in your time zone. Orders do not create transactions."
              : "A CSV with the columns date, payee and amount. Category, account and notes are optional. Money out is negative."}
          </DialogDescription>
        </DialogHeader>
        {open ? <Form accounts={accounts} onClose={onClose} resource={resource} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function Form({
  accounts, onClose, resource,
}: {
  accounts?: Option[];
  onClose: () => void;
  resource: "transactions" | "orders";
}) {
  const [account, setAccount] = useState(accounts?.[0]?.value ?? "");
  const [file, setFile] = useState<File | null>(null);
  const load = useChange(
    () => {
      const body = new FormData();
      if (accounts) body.set("account", account);
      body.set("file", file!);
      return api.post<Result>(`${resource}/import`, body);
    },
    { quiet: true },
  );
  const r = load.data;

  if (r) {
    return (
      <div className="space-y-4 text-sm">
        <p>
          <span className="font-medium">{r.imported} added.</span>{" "}
          {r.duplicates ? `${r.duplicates} skipped because they were already here. ` : ""}
          {r.error_count ? `${r.error_count} couldn't be read.` : ""}
        </p>
        {r.errors.length ? (
          <ul className="max-h-48 space-y-1 overflow-y-auto rounded-md border p-3 text-muted-foreground">
            {r.errors.map((e) => (
              <li key={e.line}>
                Line {e.line}: {e.problem}
              </li>
            ))}
            {r.error_count > r.errors.length ? <li>and {r.error_count - r.errors.length} more</li> : null}
          </ul>
        ) : null}
        <DialogFooter>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </div>
    );
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        load.mutate(undefined);
      }}
    >
      <Field label="File" error={load.error?.fields.file}>
        {(p) => <Input {...p} type="file" accept=".csv,text/csv" required onChange={(e) => setFile(e.target.files?.[0] ?? null)} />}
      </Field>
      {accounts ? (
        <Field label="Account" hint="Used for rows that don't name one." error={load.error?.fields.account}>
          {(p) => <Choice {...p} value={account} onChange={setAccount} options={accounts} />}
        </Field>
      ) : null}
      {load.error && !Object.keys(load.error.fields).length ? (
        <p role="alert" className="text-sm text-critical">
          {load.error.message}
        </p>
      ) : null}
      <DialogFooter className="gap-2 sm:gap-0">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={!file || load.isPending}>
          Import
        </Button>
      </DialogFooter>
    </form>
  );
}
