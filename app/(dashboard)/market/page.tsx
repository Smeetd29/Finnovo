"use client";

import { formatDistanceToNow } from "date-fns";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  ExternalLink,
  Newspaper,
  Scale,
  TrendingUp,
} from "lucide-react";

import { useGetMarketInsights } from "@/features/market/api/use-get-market-insights";
import type { MarketStance } from "@/lib/market-signals";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

const STANCE_LABEL: Record<MarketStance, string> = {
  constructive: "Lean constructive",
  neutral: "Neutral / hold context",
  cautious: "Caution / review risk",
  monitor: "Mixed — monitor",
};

const STANCE_BADGE: Record<
  MarketStance,
  "default" | "secondary" | "destructive" | "outline"
> = {
  constructive: "default",
  neutral: "secondary",
  cautious: "destructive",
  monitor: "outline",
};

function formatPct(n: number | null) {
  if (n === null || Number.isNaN(n)) return "—";
  const sign = n > 0 ? "+" : "";
  return `${sign}${n.toFixed(2)}%`;
}

const MarketPage = () => {
  const query = useGetMarketInsights();

  if (query.isLoading) {
    return (
      <div className="max-w-screen-2xl mx-auto w-full pb-10 pt-6 space-y-6">
        <Card className="border-none drop-shadow-sm">
          <CardHeader>
            <Skeleton className="h-8 w-64" />
            <Skeleton className="h-4 w-full max-w-xl mt-2" />
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 md:grid-cols-3">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-28 w-full" />
              ))}
            </div>
            <Skeleton className="h-48 w-full" />
          </CardContent>
        </Card>
      </div>
    );
  }

  if (query.isError || !query.data) {
    return (
      <div className="max-w-screen-2xl mx-auto w-full pb-10 pt-6">
        <Card className="border-none drop-shadow-sm">
          <CardHeader>
            <CardTitle>Market & news</CardTitle>
            <CardDescription>
              Could not load insights. Please refresh or try again later.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  const { indices, news, source, generatedAt, feeds } = query.data;

  return (
    <div className="max-w-screen-2xl mx-auto w-full pb-10 pt-6 space-y-6">
      <Card className="border-none drop-shadow-sm">
        <CardHeader className="gap-y-2 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-1">
            <CardTitle className="text-xl flex items-center gap-2">
              <TrendingUp className="size-5 text-blue-600 shrink-0" />
              Market analysis & news
            </CardTitle>
            <CardDescription className="max-w-2xl">
              Headlines and a simple keyword-based read to help you frame
              decisions—not personalized investment advice. Always match any
              action to your goals, timeline, and risk tolerance.
            </CardDescription>
          </div>
          <div className="flex flex-col items-start gap-1 lg:items-end">
            <Badge variant={source === "live" ? "default" : "outline"}>
              {source === "live"
                ? "Public feeds (RSS + quotes)"
                : "Offline sample"}
            </Badge>
            <span className="text-xs text-muted-foreground text-right max-w-[220px]">
              Updated{" "}
              {formatDistanceToNow(new Date(generatedAt), { addSuffix: true })}
              {feeds && source === "live" && (
                <>
                  {" "}
                  · News: {feeds.news === "public_rss" ? "RSS" : "sample"} ·
                  Quotes:{" "}
                  {feeds.indices === "yahoo_or_stooq" ? "delayed" : "sample"}
                </>
              )}
            </span>
          </div>
        </CardHeader>
        <CardContent className="space-y-8">
          <div
            className="flex gap-3 rounded-lg border border-amber-200/80 bg-amber-50/80 dark:bg-amber-950/20 dark:border-amber-900/50 px-4 py-3 text-sm text-amber-950 dark:text-amber-100"
            role="note"
          >
            <AlertTriangle className="size-5 shrink-0 text-amber-600 dark:text-amber-400" />
            <p>
              <span className="font-medium">Not financial advice.</span> Signals
              here are automated heuristics for learning and organization only.
              They do not know your portfolio, tax situation, or suitability.
              {source === "sample" && (
                <>
                  {" "}
                  Live headlines and quotes could not be loaded (network or
                  feed issue). Showing sample data until the next refresh.
                </>
              )}
            </p>
          </div>

          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <Scale className="size-4 text-muted-foreground" />
              <h2 className="text-lg font-semibold tracking-tight">
                Market snapshot
              </h2>
            </div>
            <p className="text-sm text-muted-foreground max-w-2xl">
              Broad proxies for US equities. Percent changes are from your data
              source (live quotes or illustrative sample values).
            </p>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {indices.map((idx) => {
                const up = idx.changePct !== null && idx.changePct > 0;
                const down = idx.changePct !== null && idx.changePct < 0;
                return (
                  <Card key={idx.symbol} className="shadow-none border-slate-200/80">
                    <CardHeader className="pb-2">
                      <CardDescription>{idx.name}</CardDescription>
                      <CardTitle className="text-2xl tabular-nums">
                        {idx.price !== null
                          ? idx.price.toLocaleString(undefined, {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })
                          : "—"}
                        <span className="text-sm font-normal text-muted-foreground ml-2">
                          {idx.symbol}
                        </span>
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="pt-0">
                      <div
                        className={`inline-flex items-center gap-1 text-sm font-medium tabular-nums ${
                          up
                            ? "text-emerald-600"
                            : down
                              ? "text-red-600"
                              : "text-muted-foreground"
                        }`}
                      >
                        {up ? (
                          <ArrowUpRight className="size-4" />
                        ) : down ? (
                          <ArrowDownRight className="size-4" />
                        ) : null}
                        {formatPct(idx.changePct)}
                        <span className="text-muted-foreground font-normal">
                          session
                        </span>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </section>

          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <Newspaper className="size-4 text-muted-foreground" />
              <h2 className="text-lg font-semibold tracking-tight">
                News → framing
              </h2>
            </div>
            <p className="text-sm text-muted-foreground max-w-2xl">
              Each story gets a coarse stance and themes to research. Use this
              to decide what to read next or what to discuss with a professional—not
              as a buy/sell trigger.
            </p>
            <ul className="space-y-4">
              {news.map((item) => (
                <li key={item.id}>
                  <Card className="shadow-none border-slate-200/80 overflow-hidden">
                    <CardHeader className="pb-2 space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1 min-w-0 flex-1">
                          <p className="text-xs text-muted-foreground uppercase tracking-wide">
                            {item.source} ·{" "}
                            {formatDistanceToNow(
                              new Date(item.datetime * 1000),
                              { addSuffix: true },
                            )}
                          </p>
                          <CardTitle className="text-base leading-snug font-semibold">
                            {item.headline}
                          </CardTitle>
                        </div>
                        <Badge variant={STANCE_BADGE[item.stance]}>
                          {STANCE_LABEL[item.stance]}
                        </Badge>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-4 pt-0">
                      {item.summary ? (
                        <p className="text-sm text-muted-foreground leading-relaxed">
                          {item.summary}
                        </p>
                      ) : null}
                      <div className="rounded-md bg-slate-50 dark:bg-slate-900/40 px-3 py-2 text-sm">
                        <span className="font-medium text-foreground">
                          Why this label:{" "}
                        </span>
                        {item.stanceRationale}
                      </div>
                      <div>
                        <p className="text-xs font-medium text-muted-foreground mb-1.5">
                          Themes / products to study (illustrative)
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {item.focusAreas.map((area) => (
                            <Badge key={area} variant="outline" className="font-normal">
                              {area}
                            </Badge>
                          ))}
                        </div>
                      </div>
                      {item.related.length > 0 && (
                        <div>
                          <p className="text-xs font-medium text-muted-foreground mb-1.5">
                            Related tickers / tags
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {item.related.map((r) => (
                              <Badge
                                key={r}
                                variant="secondary"
                                className="font-normal"
                              >
                                {r}
                              </Badge>
                            ))}
                          </div>
                        </div>
                      )}
                      <Button variant="outline" size="sm" asChild>
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="gap-1.5"
                        >
                          Read source
                          <ExternalLink className="size-3.5" />
                        </a>
                      </Button>
                    </CardContent>
                  </Card>
                </li>
              ))}
            </ul>
          </section>
        </CardContent>
      </Card>
    </div>
  );
};

export default MarketPage;
