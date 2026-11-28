"use client";

import { ScanLine, Trash2, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Choice, Field } from "@/components/app/form";
import { useAsk } from "@/components/chat/ask";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { useChange, useMoney, useSession } from "@/lib/hooks";
import type { Account, Category, Transaction } from "@/lib/types";
import { cn } from "@/lib/utils";

type Props = {
  target: Transaction | "new" | null;
  onClose: () => void;
  onDelete: (id: number) => void;
  onCategoryChanged: (row: Transaction) => void;
  accounts: Account[];
  categories: Category[];
};

export function TransactionDialog(props: Props) {
  const { target, onClose } = props;
  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{target === "new" ? "Add transaction" : "Edit transaction"}</DialogTitle>
          <DialogDescription className="sr-only">Transaction details</DialogDescription>
        </DialogHeader>
        {target ? <Form {...props} existing={target === "new" ? null : target} /> : null}
      </DialogContent>
    </Dialog>
  );
}

type Scan = { payee: string; date: string | null; total: string | null; category: number | null };

function Form({ existing, onClose, onDelete, onCategoryChanged, accounts, categories }: Props & { existing: Transaction | null }) {
  const money = useMoney();
  const timeZone = useSession().data?.user?.timezone ?? "UTC";
  const [out, setOut] = useState(existing ? existing.amount < 0 : true);
  const [form, setForm] = useState({
    payee: existing?.payee ?? "",
    amount: existing ? String(Math.abs(existing.amount)) : "",
    date: existing?.date ?? new Date().toLocaleDateString("sv-SE", { timeZone }),
    account: String(existing?.account ?? accounts[0]?.id ?? ""),
    category: String(existing?.category ?? "none"),
    notes: existing?.notes ?? "",
    is_transfer: existing?.is_transfer ?? false,
  });
  const set = (change: Partial<typeof form>) => setForm((f) => ({ ...f, ...change }));

  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [dropReceipt, setDropReceipt] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const { chosen } = useAsk().chat;
  const [scanning, setScanning] = useState(false);

  useEffect(() => {
    if (!file) return setPreview(null);
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // If the photo fails after the row is saved, retrying must not add it twice.
  const savedId = useRef(existing?.id ?? null);
  const save = useChange(
    async () => {
      const body = {
        ...form,
        amount: out ? `-${form.amount}` : form.amount,
        account: Number(form.account),
        category: form.is_transfer || form.category === "none" ? null : Number(form.category),
      };
      const row = savedId.current
        ? await api.patch<Transaction>(`transactions/${savedId.current}`, body)
        : await api.post<Transaction>("transactions", body);
      savedId.current = row.id;
      if (file) {
        const upload = new FormData();
        upload.set("receipt", file);
        await api.post(`transactions/${row.id}/receipt`, upload);
      } else if (dropReceipt) {
        await api.delete(`transactions/${row.id}/receipt`);
      }
      return row;
    },
    {
      success: existing ? "Transaction updated" : "Transaction added",
      quiet: true,
      onDone: (row) => {
        if (existing && row.category !== existing.category) onCategoryChanged(row);
        onClose();
      },
    },
  );

  const scan = async () => {
    if (!file) return;
    setScanning(true);
    try {
      const upload = new FormData();
      upload.set("receipt", file);
      if (chosen?.vision) upload.set("model", chosen.id);
      const found = await api.post<Scan>("assistant/scan-receipt", upload);
      setOut(true);
      set({
        ...(found.payee && { payee: found.payee }),
        ...(found.date && { date: found.date }),
        ...(found.total && { amount: found.total }),
        ...(found.category && { category: String(found.category) }),
      });
      toast.success("Filled in from the receipt. Check it before saving.");
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setScanning(false);
    }
  };

  const errors = save.error?.fields ?? {};
  const shown = preview ?? (existing?.has_receipt && !dropReceipt ? `/api/transactions/${existing.id}/receipt` : null);

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(undefined);
      }}
    >
      <div className="grid grid-cols-2 gap-1 rounded-md bg-muted p-1" role="group" aria-label="Direction">
        {[
          [true, "Money out"],
          [false, "Money in"],
        ].map(([value, label]) => (
          <button
            key={String(label)}
            type="button"
            aria-pressed={out === value}
            onClick={() => setOut(value as boolean)}
            className={cn("rounded-[7px] py-1.5 text-sm font-medium transition-colors", out === value ? "bg-card shadow-sm" : "text-muted-foreground hover:text-foreground")}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-4">
        <Field label={`Amount (${money.symbol})`} error={errors.amount}>
          {(p) => <Input {...p} type="number" min="0.01" step="0.01" inputMode="decimal" required value={form.amount} onChange={(e) => set({ amount: e.target.value })} />}
        </Field>
        <Field label="Date" error={errors.date}>
          {(p) => <Input {...p} type="date" required value={form.date} onChange={(e) => set({ date: e.target.value })} />}
        </Field>
      </div>
      <Field label="Payee" error={errors.payee}>
        {(p) => <Input {...p} required maxLength={120} value={form.payee} onChange={(e) => set({ payee: e.target.value })} />}
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Account" error={errors.account}>
          {(p) => <Choice {...p} value={form.account} onChange={(account) => set({ account })} options={accounts.map((a) => ({ value: String(a.id), label: a.name }))} />}
        </Field>
        <Field label="Category" error={errors.category}>
          {(p) => (
            <Choice
              {...p}
              value={form.is_transfer ? "none" : form.category}
              onChange={(category) => set({ category, is_transfer: false })}
              options={[{ value: "none", label: "None" }, ...categories.map((c) => ({ value: String(c.id), label: c.name }))]}
            />
          )}
        </Field>
      </div>
      <Field label="Notes (optional)" error={errors.notes}>
        {(p) => <Input {...p} maxLength={300} value={form.notes} onChange={(e) => set({ notes: e.target.value })} />}
      </Field>
      <div className="flex items-start gap-2">
        <Checkbox id="transfer" className="mt-0.5" checked={form.is_transfer} onCheckedChange={(on) => set({ is_transfer: on === true })} />
        <Label htmlFor="transfer" className="font-normal leading-snug">
          Transfer between my own accounts
          <span className="block text-xs text-muted-foreground">Left out of income and spending.</span>
        </Label>
      </div>

      <div className="space-y-2">
        <input
          ref={picker}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="sr-only"
          tabIndex={-1}
          aria-label="Receipt image"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            e.target.value = "";
          }}
        />
        {shown ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={shown} alt="Receipt" className="max-h-44 w-full rounded-md border bg-muted object-contain" />
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => picker.current?.click()}>
            <Upload aria-hidden /> {shown ? "Replace receipt" : "Attach receipt"}
          </Button>
          {file ? (
            <Button type="button" variant="outline" size="sm" disabled={scanning} onClick={scan}>
              <ScanLine aria-hidden /> {scanning ? "Reading" : "Fill in from receipt"}
            </Button>
          ) : null}
          {shown ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => (setFile(null), setDropReceipt(true))}>
              Remove
            </Button>
          ) : null}
        </div>
        {file ? <p className="text-xs text-muted-foreground">Filling in from a receipt sends the photo to the assistant&apos;s model{chosen?.vision ? ` (${chosen.name})` : ""}.</p> : null}
        {errors.receipt ? <p className="text-xs text-critical">{errors.receipt}</p> : null}
      </div>

      {save.error && !Object.keys(errors).length ? (
        <p role="alert" className="text-sm text-critical">
          {save.error.message}
        </p>
      ) : null}
      <DialogFooter className="gap-2 sm:gap-0">
        {existing ? (
          <Button type="button" variant="ghost" className="text-critical hover:text-critical sm:mr-auto" onClick={() => onDelete(existing.id)}>
            <Trash2 aria-hidden /> Delete
          </Button>
        ) : null}
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={save.isPending}>
          Save
        </Button>
      </DialogFooter>
    </form>
  );
}
