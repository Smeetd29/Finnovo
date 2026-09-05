"use client";

import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Plus, RefreshCcw, TrendingUp } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";

type GoalStatus = "planned" | "active" | "achieved";

export type InventoryGoal = {
  id: string;
  title: string;
  description: string;
  targetDate: string; // yyyy-MM-dd
  targetAmount: number;
  currentAmount: number;
  status: GoalStatus;
  createdAt: number;
};

const STORAGE_KEY = "finovo_goals_v1";

function uid() {
  return `goal_${Math.random().toString(16).slice(2)}_${Date.now()}`;
}

function normalizeGoals(goals: InventoryGoal[]): InventoryGoal[] {
  // Ensure status is consistent based on targetDate.
  const now = new Date();
  const parsed = goals.map((g) => ({
    ...g,
    status: g.status ?? "planned",
  }));

  const activeCandidates = parsed
    .filter((g) => g.status !== "achieved")
    .sort((a, b) => new Date(a.targetDate).getTime() - new Date(b.targetDate).getTime());

  return parsed.map((g) => {
    if (g.status === "achieved") return g;
    const next = activeCandidates[0];
    if (next && next.id === g.id) {
      const isSoon = new Date(g.targetDate).getTime() >= now.getTime();
      return { ...g, status: isSoon ? "active" : "planned" };
    }
    return { ...g, status: "planned" };
  });
}

function defaultGoals(): InventoryGoal[] {
  const today = new Date();
  const plusDays = (d: number) => {
    const x = new Date(today.getTime() + d * 86400000);
    const yyyy = x.getFullYear();
    const mm = String(x.getMonth() + 1).padStart(2, "0");
    const dd = String(x.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  };

  return [
    {
      id: "goal_demo_1",
      title: "Reduce stockouts on Product A",
      description: "Reorder with correct lead time + safety buffer.",
      targetDate: plusDays(10),
      targetAmount: 25000,
      currentAmount: 8200,
      status: "active",
      createdAt: Date.now() - 86400000 * 6,
    },
    {
      id: "goal_demo_2",
      title: "Increase gross margin by 3%",
      description: "Negotiate supplier costs and adjust pricing strategy.",
      targetDate: plusDays(22),
      targetAmount: 15000,
      currentAmount: 4200,
      status: "planned",
      createdAt: Date.now() - 86400000 * 4,
    },
    {
      id: "goal_demo_3",
      title: "Clear slow-moving inventory",
      description: "Identify low-turn SKUs and plan promotions or bundles.",
      targetDate: plusDays(45),
      targetAmount: 10000,
      currentAmount: 10000,
      status: "achieved",
      createdAt: Date.now() - 86400000 * 2,
    },
  ];
}

export function GoalsManager() {
  const [goals, setGoals] = useState<InventoryGoal[] | null>(null);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [targetAmount, setTargetAmount] = useState<string>("");

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        setGoals(defaultGoals());
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(defaultGoals()));
        return;
      }
      const parsed = JSON.parse(raw) as InventoryGoal[];
      setGoals(normalizeGoals(parsed));
    } catch {
      setGoals(defaultGoals());
    }
  }, []);

  const persist = (next: InventoryGoal[]) => {
    setGoals(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const nextGoal = useMemo(() => {
    if (!goals) return null;
    const active = goals
      .filter((g) => g.status !== "achieved")
      .sort((a, b) => new Date(a.targetDate).getTime() - new Date(b.targetDate).getTime());
    return active[0] ?? null;
  }, [goals]);

  const stats = useMemo(() => {
    if (!goals) return { total: 0, achieved: 0 };
    const total = goals.length;
    const achieved = goals.filter((g) => g.status === "achieved").length;
    return { total, achieved };
  }, [goals]);

  const addGoal = () => {
    if (!title.trim() || !targetDate || !targetAmount.trim()) return;
    const amt = Number(targetAmount);
    if (!Number.isFinite(amt) || amt <= 0) return;

    const next: InventoryGoal = {
      id: uid(),
      title: title.trim(),
      description: description.trim(),
      targetDate,
      targetAmount: amt,
      currentAmount: 0,
      status: "planned",
      createdAt: Date.now(),
    };

    persist(normalizeGoals([...(goals ?? []), next]));

    setTitle("");
    setDescription("");
    setTargetDate("");
    setTargetAmount("");
  };

  const setProgress = (id: string, currentAmount: number) => {
    if (!goals) return;
    const next = goals.map((g) => {
      if (g.id !== id) return g;
      const achieved = currentAmount >= g.targetAmount;
      return {
        ...g,
        currentAmount: currentAmount,
        status: achieved ? "achieved" : g.status,
      };
    });

    persist(normalizeGoals(next));
  };

  if (!goals) {
    return (
      <div className="max-w-6xl mx-auto w-full pb-10 pt-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          <Card>
            <CardHeader>
              <Skeleton className="h-6 w-48" />
            </CardHeader>
            <CardContent>
              <Skeleton className="h-10 w-full" />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <Skeleton className="h-6 w-48" />
            </CardHeader>
            <CardContent>
              <Skeleton className="h-10 w-full" />
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto w-full pb-10 pt-6 space-y-8">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <Card className="border-none drop-shadow-sm lg:col-span-2">
          <CardHeader className="flex flex-row items-start justify-between gap-4">
            <div className="space-y-1">
              <CardTitle className="text-xl flex items-center gap-2">
                <TrendingUp className="size-5 text-blue-600" />
                Goals & progress
              </CardTitle>
              <p className="text-sm text-muted-foreground">
                Next goal is picked automatically from your saved goals.
              </p>
            </div>
            <div className="text-sm text-muted-foreground">
              Goals: {stats.total} · Achieved: {stats.achieved}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {nextGoal ? (
              <>
                <div className="space-y-1">
                  <div className="text-lg font-semibold">{nextGoal.title}</div>
                  <div className="text-sm text-muted-foreground">
                    Due: {nextGoal.targetDate}
                  </div>
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-sm">
                    <span>
                      Progress:{" "}
                      {Math.min(100, Math.round((nextGoal.currentAmount / nextGoal.targetAmount) * 100))}%
                    </span>
                    <span>
                      {nextGoal.currentAmount.toLocaleString("en-IN")} /{" "}
                      {nextGoal.targetAmount.toLocaleString("en-IN")}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-muted overflow-hidden">
                    <div
                      className="h-2 bg-blue-600"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round(
                            (nextGoal.currentAmount / nextGoal.targetAmount) * 100,
                          ),
                        )}%`,
                      }}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <Label htmlFor="next-current">Update current progress</Label>
                    <Input
                      id="next-current"
                      inputMode="numeric"
                      value={String(nextGoal.currentAmount)}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (!Number.isNaN(v)) setProgress(nextGoal.id, v);
                      }}
                    />
                  </div>
                  <div className="flex items-end">
                    <Button
                      variant="outline"
                      className="w-full"
                      onClick={() =>
                        setProgress(nextGoal.id, nextGoal.targetAmount)
                      }
                    >
                      <CheckCircle2 className="size-4 mr-2" />
                      Mark achieved
                    </Button>
                  </div>
                </div>
              </>
            ) : (
              <div className="text-sm text-muted-foreground">
                All goals are achieved. Add a new goal to continue.
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="border-none drop-shadow-sm">
          <CardHeader>
            <CardTitle className="text-xl">Add a goal</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label>Title</Label>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Reduce stockouts on Product A" />
            </div>
            <div className="space-y-2">
              <Label>Description</Label>
              <Textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="What actions will you take?"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Target date</Label>
                <Input type="date" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Target amount (INR)</Label>
                <Input
                  inputMode="numeric"
                  value={targetAmount}
                  onChange={(e) => setTargetAmount(e.target.value)}
                  placeholder="25000"
                />
              </div>
            </div>
            <Button onClick={addGoal} className="w-full">
              <Plus className="size-4 mr-2" />
              Add goal
            </Button>
          </CardContent>
        </Card>
      </div>

      <Card className="border-none drop-shadow-sm">
        <CardHeader className="flex flex-row items-center justify-between gap-4">
          <CardTitle className="text-xl">Your goals</CardTitle>
          <Button
            variant="outline"
            onClick={() => {
              const next = defaultGoals();
              persist(next);
            }}
          >
            <RefreshCcw className="size-4 mr-2" />
            Reset demo goals
          </Button>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {goals
              .slice()
              .sort((a, b) => new Date(a.targetDate).getTime() - new Date(b.targetDate).getTime())
              .map((g) => {
                const pct = g.targetAmount
                  ? Math.min(100, Math.round((g.currentAmount / g.targetAmount) * 100))
                  : 0;
                const statusColor =
                  g.status === "achieved"
                    ? "bg-emerald-500/15 text-emerald-700 border-emerald-500/30"
                    : g.status === "active"
                      ? "bg-blue-500/15 text-blue-700 border-blue-500/30"
                      : "bg-muted text-muted-foreground border-border";
                return (
                  <div key={g.id} className="rounded-lg border p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="font-semibold">{g.title}</div>
                        <div className="text-sm text-muted-foreground">
                          Due: {g.targetDate}
                        </div>
                      </div>
                      <div
                        className={`text-xs px-2 py-1 rounded-full border ${statusColor}`}
                      >
                        {g.status}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-sm">
                        <span>{pct}%</span>
                        <span>
                          {g.currentAmount.toLocaleString("en-IN")} /{" "}
                          {g.targetAmount.toLocaleString("en-IN")}
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-muted overflow-hidden">
                        <div
                          className="h-2 bg-blue-600"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="text-sm text-muted-foreground">
                        {g.description || "—"}
                      </div>
                      <div className="flex gap-2">
                        <Input
                          className="flex-1"
                          inputMode="numeric"
                          value={String(g.currentAmount)}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (!Number.isNaN(v)) setProgress(g.id, v);
                          }}
                        />
                        <Button
                          variant="outline"
                          onClick={() => setProgress(g.id, g.targetAmount)}
                        >
                          <CheckCircle2 className="size-4" />
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

