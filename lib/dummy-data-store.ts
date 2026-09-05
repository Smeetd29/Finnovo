import {
  eachDayOfInterval,
  format,
  parse,
  subDays,
  differenceInDays,
} from "date-fns";
import { createId } from "@paralleldrive/cuid2";

import type { accounts, categories, transactions } from "@/db/schema";
import {
  calculatePercentageChange,
  fillMissingDays,
} from "@/lib/utils";
import { convertAmountToMiliunits } from "@/lib/utils";

export type AccountRow = typeof accounts.$inferSelect;
export type CategoryRow = typeof categories.$inferSelect;
export type TransactionRow = typeof transactions.$inferSelect;

type UserStore = {
  accounts: AccountRow[];
  categories: CategoryRow[];
  transactions: TransactionRow[];
};

const byUser = new Map<string, UserStore>();

function seedCategories(userId: string): CategoryRow[] {
  const base = ["Food", "Rent", "Utilities", "Clothing", "Transport"];
  return base.map((name, i) => ({
    id: `dummy_cat_${userId.slice(-8)}_${i}`,
    name,
    userId,
    plaidId: null,
  }));
}

function seedAccounts(userId: string): AccountRow[] {
  return [
    {
      id: `dummy_acc_${userId.slice(-8)}_1`,
      name: "Checking",
      userId,
      plaidId: null,
    },
    {
      id: `dummy_acc_${userId.slice(-8)}_2`,
      name: "Savings",
      userId,
      plaidId: null,
    },
  ];
}

function seedTransactions(
  userId: string,
  cats: CategoryRow[],
  accs: AccountRow[],
): TransactionRow[] {
  const defaultTo = new Date();
  const defaultFrom = subDays(defaultTo, 90);
  const days = eachDayOfInterval({ start: defaultFrom, end: defaultTo });
  const out: TransactionRow[] = [];
  const primaryAccount = accs[0]!;

  days.forEach((day, dayIdx) => {
    const n = 1 + (dayIdx % 3);
    for (let i = 0; i < n; i++) {
      const cat = cats[(dayIdx + i) % cats.length]!;
      const isExpense = (dayIdx + i) % 5 !== 0;
      let amountUsd = 25;
      if (cat.name === "Rent") amountUsd = 1200 + (i % 2);
      else if (cat.name === "Utilities") amountUsd = 80 + i * 5;
      else if (cat.name === "Food") amountUsd = 15 + (dayIdx % 10);
      else amountUsd = 40 + i * 3;

      const amount = convertAmountToMiliunits(
        isExpense ? -amountUsd : amountUsd * 0.5,
      );
      out.push({
        id: `dummy_tx_${userId.slice(-6)}_${format(day, "yyyy-MM-dd")}_${i}`,
        accountId: primaryAccount.id,
        categoryId: cat.id,
        date: day,
        amount,
        payee: isExpense ? "Demo merchant" : "Payroll",
        notes: "Demo transaction",
      });
    }
  });

  return out;
}

export function getUserStore(userId: string): UserStore {
  const hit = byUser.get(userId);
  if (hit) return hit;

  const categories = seedCategories(userId);
  const accounts = seedAccounts(userId);
  const tx = seedTransactions(userId, categories, accounts);
  const store: UserStore = { accounts, categories, transactions: tx };
  byUser.set(userId, store);
  return store;
}

export function dummyListAccounts(userId: string) {
  return getUserStore(userId).accounts.map((a) => ({
    id: a.id,
    name: a.name,
  }));
}

export function dummyGetAccount(userId: string, id: string) {
  const a = getUserStore(userId).accounts.find((x) => x.id === id);
  return a ? { id: a.id, name: a.name } : null;
}

export function dummyCreateAccount(userId: string, name: string) {
  const store = getUserStore(userId);
  const row: AccountRow = {
    id: createId(),
    name,
    userId,
    plaidId: null,
  };
  store.accounts.push(row);
  return row;
}

export function dummyBulkDeleteAccounts(userId: string, ids: string[]) {
  const store = getUserStore(userId);
  const removed: { id: string }[] = [];
  store.accounts = store.accounts.filter((a) => {
    if (!ids.includes(a.id)) return true;
    if (a.userId !== userId) return true;
    removed.push({ id: a.id });
    return false;
  });
  const deletedAccIds = new Set(removed.map((r) => r.id));
  store.transactions = store.transactions.filter(
    (t) => !deletedAccIds.has(t.accountId),
  );
  return removed;
}

export function dummyUpdateAccount(userId: string, id: string, name: string) {
  const store = getUserStore(userId);
  const idx = store.accounts.findIndex((a) => a.id === id);
  if (idx === -1) return null;
  store.accounts[idx] = { ...store.accounts[idx]!, name };
  return store.accounts[idx];
}

export function dummyDeleteAccount(userId: string, id: string) {
  const store = getUserStore(userId);
  const idx = store.accounts.findIndex((a) => a.id === id);
  if (idx === -1) return null;
  store.accounts.splice(idx, 1);
  store.transactions = store.transactions.filter((t) => t.accountId !== id);
  return { id };
}

export function dummyListCategories(userId: string) {
  return getUserStore(userId).categories.map((c) => ({
    id: c.id,
    name: c.name,
  }));
}

export function dummyGetCategory(userId: string, id: string) {
  const c = getUserStore(userId).categories.find((x) => x.id === id);
  return c ? { id: c.id, name: c.name } : null;
}

export function dummyCreateCategory(userId: string, name: string) {
  const store = getUserStore(userId);
  const row: CategoryRow = {
    id: createId(),
    name,
    userId,
    plaidId: null,
  };
  store.categories.push(row);
  return row;
}

export function dummyBulkDeleteCategories(userId: string, ids: string[]) {
  const store = getUserStore(userId);
  const removed: { id: string }[] = [];
  const removedIds = new Set<string>();
  store.categories = store.categories.filter((c) => {
    if (!ids.includes(c.id)) return true;
    if (c.userId !== userId) return true;
    removed.push({ id: c.id });
    removedIds.add(c.id);
    return false;
  });
  store.transactions = store.transactions.map((t) =>
    t.categoryId && removedIds.has(t.categoryId)
      ? { ...t, categoryId: null }
      : t,
  );
  return removed;
}

export function dummyUpdateCategory(userId: string, id: string, name: string) {
  const store = getUserStore(userId);
  const idx = store.categories.findIndex((c) => c.id === id);
  if (idx === -1) return null;
  store.categories[idx] = { ...store.categories[idx]!, name };
  return store.categories[idx];
}

export function dummyDeleteCategory(userId: string, id: string) {
  const store = getUserStore(userId);
  const idx = store.categories.findIndex((c) => c.id === id);
  if (idx === -1) return null;
  store.categories.splice(idx, 1);
  store.transactions = store.transactions.map((t) =>
    t.categoryId === id ? { ...t, categoryId: null } : t,
  );
  return { id };
}

export function dummyListTransactions(
  userId: string,
  startDate: Date,
  endDate: Date,
  accountId?: string,
) {
  const store = getUserStore(userId);
  const accNames = new Map(store.accounts.map((a) => [a.id, a.name]));
  const catNames = new Map(store.categories.map((c) => [c.id, c.name]));

  return store.transactions
    .filter(
      (t) =>
        t.date >= startDate &&
        t.date <= endDate &&
        (!accountId || t.accountId === accountId) &&
        accNames.has(t.accountId),
    )
    .sort((a, b) => b.date.getTime() - a.date.getTime())
    .map((t) => ({
      id: t.id,
      date: t.date,
      category: t.categoryId ? (catNames.get(t.categoryId) ?? null) : null,
      categoryId: t.categoryId,
      payee: t.payee,
      amount: t.amount,
      notes: t.notes,
      account: accNames.get(t.accountId) ?? "",
      accountId: t.accountId,
    }));
}

export function dummyGetTransaction(userId: string, id: string) {
  const store = getUserStore(userId);
  const t = store.transactions.find((x) => x.id === id);
  if (!t) return null;
  const acc = store.accounts.find((a) => a.id === t.accountId);
  if (!acc || acc.userId !== userId) return null;
  return {
    id: t.id,
    date: t.date,
    categoryId: t.categoryId,
    payee: t.payee,
    amount: t.amount,
    notes: t.notes,
    accountId: t.accountId,
  };
}

export function dummyCreateTransaction(
  userId: string,
  values: Omit<TransactionRow, "id">,
) {
  const store = getUserStore(userId);
  const row: TransactionRow = { ...values, id: createId() };
  store.transactions.push(row);
  return row;
}

export function dummyBulkCreateTransactions(
  userId: string,
  rows: Omit<TransactionRow, "id">[],
) {
  const store = getUserStore(userId);
  const created = rows.map((r) => ({ ...r, id: createId() }));
  store.transactions.push(...created);
  return created;
}

export function dummyBulkDeleteTransactions(userId: string, ids: string[]) {
  const store = getUserStore(userId);
  const removed: { id: string }[] = [];
  store.transactions = store.transactions.filter((t) => {
    if (!ids.includes(t.id)) return true;
    const acc = store.accounts.find((a) => a.id === t.accountId);
    if (acc && acc.userId === userId) {
      removed.push({ id: t.id });
      return false;
    }
    return true;
  });
  return removed;
}

export function dummyUpdateTransaction(
  userId: string,
  id: string,
  values: Partial<Omit<TransactionRow, "id">>,
) {
  const store = getUserStore(userId);
  const idx = store.transactions.findIndex((t) => t.id === id);
  if (idx === -1) return null;
  const acc = store.accounts.find((a) => a.id === store.transactions[idx]!.accountId);
  if (!acc || acc.userId !== userId) return null;
  store.transactions[idx] = { ...store.transactions[idx]!, ...values };
  return store.transactions[idx];
}

export function dummyDeleteTransaction(userId: string, id: string) {
  const store = getUserStore(userId);
  const idx = store.transactions.findIndex((t) => t.id === id);
  if (idx === -1) return null;
  const acc = store.accounts.find((a) => a.id === store.transactions[idx]!.accountId);
  if (!acc || acc.userId !== userId) return null;
  store.transactions.splice(idx, 1);
  return { id };
}

function financialTotals(
  store: UserStore,
  userId: string,
  start: Date,
  end: Date,
  accountId?: string,
) {
  let income = 0;
  let expenses = 0;
  const accIds = new Set(store.accounts.filter((a) => a.userId === userId).map((a) => a.id));

  for (const t of store.transactions) {
    if (!accIds.has(t.accountId)) continue;
    if (accountId && t.accountId !== accountId) continue;
    if (t.date < start || t.date > end) continue;
    if (t.amount >= 0) income += t.amount;
    else expenses += t.amount;
  }
  const remaining = income + expenses;
  return { income, expenses, remaining };
}

export function dummyGetSummary(
  userId: string,
  from?: string,
  to?: string,
  accountId?: string,
) {
  const store = getUserStore(userId);
  const defaultTo = new Date();
  const defaultFrom = subDays(defaultTo, 30);
  const startDate = from
    ? parse(from, "yyyy-MM-dd", new Date())
    : defaultFrom;
  const endDate = to ? parse(to, "yyyy-MM-dd", new Date()) : defaultTo;

  const periodLength = differenceInDays(endDate, startDate) + 1;
  const lastPeriodStart = subDays(startDate, periodLength);
  const lastPeriodEnd = subDays(endDate, periodLength);

  const current = financialTotals(store, userId, startDate, endDate, accountId);
  const last = financialTotals(
    store,
    userId,
    lastPeriodStart,
    lastPeriodEnd,
    accountId,
  );

  const incomeChange = calculatePercentageChange(current.income, last.income);
  const expensesChange = calculatePercentageChange(
    current.expenses,
    last.expenses,
  );
  const remainingChange = calculatePercentageChange(
    current.remaining,
    last.remaining,
  );

  const catMap = new Map<string, number>();
  const accIds = new Set(store.accounts.map((a) => a.id));
  const catIdToName = new Map(store.categories.map((c) => [c.id, c.name]));

  for (const t of store.transactions) {
    if (!accIds.has(t.accountId)) continue;
    if (accountId && t.accountId !== accountId) continue;
    if (t.date < startDate || t.date > endDate) continue;
    if (t.amount >= 0) continue;
    if (!t.categoryId) continue;
    const name = catIdToName.get(t.categoryId) ?? "Uncategorized";
    catMap.set(name, (catMap.get(name) ?? 0) + Math.abs(t.amount));
  }

  const sorted = Array.from(catMap.entries()).sort((a, b) => b[1] - a[1]);
  const topCategories = sorted.slice(0, 3).map(([name, value]) => ({
    name,
    value,
  }));
  const otherCategories = sorted.slice(3);
  const otherSum = otherCategories.reduce((s, [, v]) => s + v, 0);
  const finalCategories = [...topCategories];
  if (otherCategories.length > 0) {
    finalCategories.push({ name: "Other", value: otherSum });
  }

  const dayMap = new Map<
    string,
    { date: Date; income: number; expenses: number }
  >();
  for (const t of store.transactions) {
    if (!accIds.has(t.accountId)) continue;
    if (accountId && t.accountId !== accountId) continue;
    if (t.date < startDate || t.date > endDate) continue;
    const key = format(t.date, "yyyy-MM-dd");
    const cur = dayMap.get(key) ?? {
      date: t.date,
      income: 0,
      expenses: 0,
    };
    if (t.amount >= 0) cur.income += t.amount;
    else cur.expenses += Math.abs(t.amount);
    dayMap.set(key, cur);
  }

  const activeDays = Array.from(dayMap.values()).sort(
    (a, b) => a.date.getTime() - b.date.getTime(),
  );

  const days = fillMissingDays(activeDays, startDate, endDate);

  return {
    data: {
      remainingAmount: current.remaining,
      remainingChange,
      incomeAmount: current.income,
      incomeChange,
      expensesAmount: current.expenses,
      expensesChange,
      categories: finalCategories,
      days,
    },
  };
}
