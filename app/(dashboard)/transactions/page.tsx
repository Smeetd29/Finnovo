"use client";

import { format } from "date-fns";
import { ImageIcon, Plus, Upload } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";

import { DashboardPageShell } from "@/components/dashboard/dashboard-page-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatCurrencyDetailed } from "@/lib/utils";

type TxRow = {
  id: string;
  date: Date;
  payee: string;
  category: string;
  amount: number;
  /** Local object URL for receipt preview — only in this session */
  receiptUrl?: string | null;
};

const CATEGORY_OPTIONS = [
  "Income",
  "Rent",
  "Food",
  "Utilities",
  "Transport",
  "Other",
] as const;

function seedRows(): TxRow[] {
  const base = [
    { date: new Date(2026, 2, 24), payee: "Payroll deposit", category: "Income", amount: 3200 },
    { date: new Date(2026, 2, 23), payee: "City Property Mgmt", category: "Rent", amount: -1200 },
    { date: new Date(2026, 2, 22), payee: "Whole Foods", category: "Food", amount: -86.42 },
    { date: new Date(2026, 2, 21), payee: "Utility Co", category: "Utilities", amount: -94.1 },
    { date: new Date(2026, 2, 20), payee: "Gas station", category: "Transport", amount: -48 },
    { date: new Date(2026, 2, 19), payee: "Coffee shop", category: "Food", amount: -12.5 },
    { date: new Date(2026, 2, 18), payee: "Transfer in", category: "Income", amount: 500 },
  ];
  return base.map((r, i) => ({
    id: `seed_${i}`,
    ...r,
  }));
}

export default function TransactionsPage() {
  const [rows, setRows] = useState<TxRow[]>(seedRows);
  const [open, setOpen] = useState(false);

  const [payee, setPayee] = useState("");
  const [category, setCategory] = useState<string>(CATEGORY_OPTIONS[0]!);
  const [amountStr, setAmountStr] = useState("");
  const [dateStr, setDateStr] = useState(format(new Date(), "yyyy-MM-dd"));
  const [receiptPreview, setReceiptPreview] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const formId = useId();

  const revokePreview = useCallback(() => {
    setReceiptPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, []);

  useEffect(() => {
    return () => {
      if (receiptPreview) URL.revokeObjectURL(receiptPreview);
    };
  }, [receiptPreview]);

  const onPickFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    revokePreview();
    if (!file || !file.type.startsWith("image/")) {
      setReceiptPreview(null);
      return;
    }
    setReceiptPreview(URL.createObjectURL(file));
    e.target.value = "";
  };

  const resetForm = () => {
    setPayee("");
    setCategory(CATEGORY_OPTIONS[0]!);
    setAmountStr("");
    setDateStr(format(new Date(), "yyyy-MM-dd"));
    revokePreview();
  };

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) resetForm();
  };

  const addTransaction = () => {
    const amount = Number.parseFloat(amountStr);
    if (!payee.trim() || Number.isNaN(amount)) return;

    const id =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `tx_${Date.now()}`;

    const receiptUrl = receiptPreview;

    const newRow: TxRow = {
      id,
      date: new Date(dateStr + "T12:00:00"),
      payee: payee.trim(),
      category,
      amount,
      receiptUrl: receiptUrl ?? undefined,
    };

    setRows((r) => [newRow, ...r]);
    setReceiptPreview(null);
    setPayee("");
    setCategory(CATEGORY_OPTIONS[0]!);
    setAmountStr("");
    setDateStr(format(new Date(), "yyyy-MM-dd"));
    setOpen(false);
  };

  return (
    <DashboardPageShell
      title="Transactions"
      description="Add entries and attach a receipt image from your computer (stored in this browser session only)."
    >
      <div className="mb-4 flex justify-end">
        <Button onClick={() => setOpen(true)}>
          <Plus className="mr-2 size-4" />
          Add transaction
        </Button>
      </div>

      <Card className="border border-slate-200/80 shadow-sm">
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
          <CardTitle className="text-base font-medium">All transactions</CardTitle>
        </CardHeader>
        <CardContent className="pt-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Payee</TableHead>
                <TableHead>Category</TableHead>
                <TableHead className="w-[100px]">Receipt</TableHead>
                <TableHead className="text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="whitespace-nowrap text-muted-foreground">
                    {format(r.date, "MMM d, yyyy")}
                  </TableCell>
                  <TableCell className="font-medium">{r.payee}</TableCell>
                  <TableCell>
                    <Badge variant="secondary">{r.category}</Badge>
                  </TableCell>
                  <TableCell>
                    {r.receiptUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={r.receiptUrl}
                        alt=""
                        className="h-10 w-10 rounded-md border object-cover"
                      />
                    ) : (
                      <span className="inline-flex size-10 items-center justify-center rounded-md border border-dashed bg-slate-50 text-muted-foreground">
                        <ImageIcon className="size-4" />
                      </span>
                    )}
                  </TableCell>
                  <TableCell
                    className={`text-right tabular-nums font-medium ${
                      r.amount >= 0 ? "text-emerald-700" : "text-slate-900"
                    }`}
                  >
                    {r.amount >= 0 ? "+" : ""}
                    {formatCurrencyDetailed(r.amount)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add transaction</DialogTitle>
            <DialogDescription>
              Enter details and optionally attach a receipt photo from your device.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-2">
            <div className="space-y-2">
              <Label htmlFor={`${formId}-date`}>Date</Label>
              <Input
                id={`${formId}-date`}
                type="date"
                value={dateStr}
                onChange={(e) => setDateStr(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${formId}-payee`}>Payee</Label>
              <Input
                id={`${formId}-payee`}
                value={payee}
                onChange={(e) => setPayee(e.target.value)}
                placeholder="Merchant or description"
              />
            </div>
            <div className="space-y-2">
              <Label>Category</Label>
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CATEGORY_OPTIONS.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${formId}-amount`}>Amount</Label>
              <Input
                id={`${formId}-amount`}
                inputMode="decimal"
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                placeholder="-42.50 or 1000"
              />
              <p className="text-xs text-muted-foreground">
                Use a negative number for money out, positive for money in.
              </p>
            </div>

            <div className="space-y-2">
              <Label>Receipt image</Label>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={onPickFile}
              />
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload className="mr-2 size-4" />
                  Upload from computer
                </Button>
                {receiptPreview ? (
                  <Button type="button" variant="ghost" size="sm" onClick={revokePreview}>
                    Remove image
                  </Button>
                ) : null}
              </div>
              {receiptPreview ? (
                <div className="relative mt-2 overflow-hidden rounded-md border bg-slate-50">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={receiptPreview}
                    alt="Receipt preview"
                    className="max-h-40 w-full object-contain"
                  />
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">PNG, JPG, or WebP from your PC.</p>
              )}
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              onClick={addTransaction}
              disabled={!payee.trim() || amountStr.trim() === ""}
            >
              Save transaction
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </DashboardPageShell>
  );
}
