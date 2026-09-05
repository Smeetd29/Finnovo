import { CreditCard, Landmark, Wallet } from "lucide-react";

import { DashboardPageShell } from "@/components/dashboard/dashboard-page-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCurrencyDetailed } from "@/lib/utils";

const ACCOUNTS = [
  {
    id: "1",
    name: "Everyday Checking",
    institution: "Demo Bank",
    balance: 6_842.33,
    icon: Wallet,
  },
  {
    id: "2",
    name: "High-Yield Savings",
    institution: "Demo Bank",
    balance: 12_400,
    icon: Landmark,
  },
  {
    id: "3",
    name: "Business Card",
    institution: "Demo Card",
    balance: -412.88,
    icon: CreditCard,
  },
];

export default function AccountsPage() {
  return (
    <DashboardPageShell
      title="Accounts"
      description="Balances are illustrative demo values for this build."
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {ACCOUNTS.map((a) => {
          const Icon = a.icon;
          return (
            <Card key={a.id} className="border border-slate-200/80 shadow-sm">
              <CardHeader className="flex flex-row items-start justify-between space-y-0 pb-2">
                <div>
                  <CardTitle className="text-base font-semibold">{a.name}</CardTitle>
                  <CardDescription>{a.institution}</CardDescription>
                </div>
                <Icon className="size-5 text-blue-600" strokeWidth={1.5} />
              </CardHeader>
              <CardContent>
                <p
                  className={`text-2xl font-semibold tabular-nums ${
                    a.balance < 0 ? "text-rose-700" : "text-slate-900"
                  }`}
                >
                  {formatCurrencyDetailed(a.balance)}
                </p>
                <p className="mt-2 text-xs text-muted-foreground">Available balance</p>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </DashboardPageShell>
  );
}
