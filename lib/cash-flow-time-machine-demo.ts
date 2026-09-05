export type CashFlowDemoPoint = {
  day: number; // 1..45
  // Use timestamp so charts can treat it as a numeric x when needed.
  dateMs: number;
  predictedBalance: number;
  actualBalance: number;
  incomingReceivables: number;
  outgoingPayables: number;
  isShortageZone: boolean;
  isSurplusZone: boolean;
};

export type ReceivableCustomer = {
  id: string;
  name: string;
  probabilityLatePct: number; // 0..100
  expectedDelayDays: number;
  scheduledReceiveDay: number; // baseline expectation
  expectedReceiveDay: number; // predicted receive day
  amountDue: number;
};

export type PayableItem = {
  id: string;
  category: "Rent" | "Inventory" | "Salaries" | "Utilities" | "Marketing" | "Vendor Payments" | "Taxes" | "Misc";
  amountDue: number;
  dueDay: number; // 1..45
};

export type CashFlowTimeMachineDemo = {
  startingCash: number;
  shortageThreshold: number;
  surplusThreshold: number;
  confidence: "High" | "Medium" | "Low";
  daily: CashFlowDemoPoint[]; // length 45
  receivables: ReceivableCustomer[];
  payables: PayableItem[];
};

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

function offeredNoise(day: number) {
  // Deterministic pseudo-random wobble (no Math.random) for stable UI.
  return Math.round(900 * Math.sin(day / 5) + 300 * Math.cos(day / 3) + (day % 7 - 3) * 80);
}

function operationalNetExpense(day: number) {
  // Negative means cash leaving the business (daily burn).
  const base = -1900;
  const seasonal = Math.round(220 * Math.sin(day / 9));
  // A small "business cycle" lift every ~11 days.
  const cycleLift = day % 11 === 0 ? 1200 : 0;
  return base + seasonal + cycleLift;
}

export function getCashFlowTimeMachineDemo(): CashFlowTimeMachineDemo {
  const startingCash = 100_000;
  // Tuned so the first shortage risk typically appears around Day 12 in this dummy dataset.
  const shortageThreshold = 74_000;
  const surplusThreshold = 104_000;
  const confidence: CashFlowTimeMachineDemo["confidence"] = "Medium";

  const receivables: ReceivableCustomer[] = [
    {
      id: "cust-a",
      name: "Customer A",
      probabilityLatePct: 72,
      expectedDelayDays: 4,
      scheduledReceiveDay: 10,
      expectedReceiveDay: 14,
      amountDue: 30_000,
    },
    {
      id: "cust-b",
      name: "Customer B",
      probabilityLatePct: 55,
      expectedDelayDays: 2,
      scheduledReceiveDay: 7,
      expectedReceiveDay: 9,
      amountDue: 45_000,
    },
    {
      id: "cust-c",
      name: "Customer C",
      probabilityLatePct: 68,
      expectedDelayDays: 6,
      scheduledReceiveDay: 18,
      expectedReceiveDay: 24,
      amountDue: 25_000,
    },
    {
      id: "cust-d",
      name: "Customer D",
      probabilityLatePct: 25,
      expectedDelayDays: 0,
      scheduledReceiveDay: 25,
      expectedReceiveDay: 25,
      amountDue: 20_000,
    },
    {
      id: "cust-e",
      name: "Customer E",
      probabilityLatePct: 80,
      expectedDelayDays: 5,
      scheduledReceiveDay: 30,
      expectedReceiveDay: 35,
      amountDue: 38_000,
    },
  ];

  const payables: PayableItem[] = [
    { id: "pay-marketing-4", category: "Marketing", amountDue: 6_500, dueDay: 4 },
    { id: "pay-rent-8", category: "Rent", amountDue: 22_000, dueDay: 8 },
    { id: "pay-vendor-10", category: "Vendor Payments", amountDue: 18_000, dueDay: 10 },
    { id: "pay-utilities-12", category: "Utilities", amountDue: 9_000, dueDay: 12 },
    // This one creates the main "next week spike" + drives the shortage dip.
    { id: "pay-inventory-13", category: "Inventory", amountDue: 42_000, dueDay: 13 },
    { id: "pay-vendor-15", category: "Vendor Payments", amountDue: 14_000, dueDay: 15 },
    { id: "pay-salaries-20", category: "Salaries", amountDue: 30_000, dueDay: 20 },
    { id: "pay-inventory-28", category: "Inventory", amountDue: 26_000, dueDay: 28 },
    { id: "pay-taxes-34", category: "Taxes", amountDue: 12_000, dueDay: 34 },
    { id: "pay-misc-42", category: "Misc", amountDue: 8_000, dueDay: 42 },
  ];

  const incomingByDay = new Map<number, number>();
  for (const c of receivables) {
    incomingByDay.set(c.expectedReceiveDay, (incomingByDay.get(c.expectedReceiveDay) ?? 0) + c.amountDue);
  }

  const outgoingByDay = new Map<number, number>();
  for (const p of payables) {
    outgoingByDay.set(p.dueDay, (outgoingByDay.get(p.dueDay) ?? 0) + p.amountDue);
  }

  const today = new Date();
  const daily: CashFlowDemoPoint[] = [];
  let balance = startingCash;

  for (let day = 1; day <= 45; day++) {
    const incomingReceivables = incomingByDay.get(day) ?? 0;
    const outgoingPayables = outgoingByDay.get(day) ?? 0;

    const operationalNet = operationalNetExpense(day);
    const unplanned = offeredNoise(day);
    const netCash = incomingReceivables - outgoingPayables + operationalNet + unplanned;

    balance += netCash;

    // "Actual" includes a small deviation from the model.
    const actualNoise = Math.round(0.18 * offeredNoise(day) + 0.25 * Math.cos(day / 4) * 1200);
    const actualBalance = balance + actualNoise;

    daily.push({
      day,
      dateMs: today.getTime() + day * 24 * 60 * 60 * 1000,
      predictedBalance: balance,
      actualBalance,
      incomingReceivables,
      outgoingPayables,
      isShortageZone: balance <= shortageThreshold,
      isSurplusZone: balance >= surplusThreshold,
    });
  }

  // Keep demo realistic: avoid extreme values for the UI.
  for (const p of daily) {
    p.predictedBalance = clamp(p.predictedBalance, -250_000, 250_000);
    p.actualBalance = clamp(p.actualBalance, -250_000, 250_000);
    p.isShortageZone = p.predictedBalance <= shortageThreshold;
    p.isSurplusZone = p.predictedBalance >= surplusThreshold;
  }

  return {
    startingCash,
    shortageThreshold,
    surplusThreshold,
    confidence,
    daily,
    receivables,
    payables,
  };
}

