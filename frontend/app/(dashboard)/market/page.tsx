"use client";

import { formatDistanceToNow } from "date-fns";
import { ExternalLink, Sparkles } from "lucide-react";

import { Delta, Loaded, Page, Panel, Tag } from "@/components/app/page";
import { Sparkline } from "@/components/charts/charts";
import { useAsk } from "@/components/chat/ask";
import { Button } from "@/components/ui/button";
import { useApi } from "@/lib/hooks";
import type { Market } from "@/lib/types";

const TONE = {
  positive: { label: "Upbeat", tone: "good" },
  cautious: { label: "Cautious", tone: "warning" },
  mixed: { label: "Mixed", tone: "info" },
  neutral: { label: "Neutral", tone: "neutral" },
} as const;

const ago = (seconds: number) => formatDistanceToNow(seconds * 1000, { addSuffix: true });

export default function MarketPage() {
  const market = useApi<Market>("market");
  const { open } = useAsk();
  return (
    <Page
      title="Market news"
      description="Headlines with a keyword-based read of their tone. Background reading, not investment advice."
      actions={
        <Button variant="outline" onClick={() => open("Read today's market headlines. Which ones could affect my business, and how?")}>
          <Sparkles aria-hidden /> What matters to me?
        </Button>
      }
    >
      <Loaded query={market} skeleton="h-[36rem]">
        {(m) => (
          <div className="space-y-6">
            {m.quotes_live ? (
              <div className="grid gap-4 md:grid-cols-3">
                {m.indices.map((i) => (
                  <Panel key={i.symbol} className="space-y-2">
                    <p className="text-sm text-muted-foreground">{i.name}</p>
                    <div className="flex items-end justify-between gap-4">
                      <div>
                        <p className="text-2xl font-semibold tracking-tight">{i.price === null ? "Unavailable" : i.price.toLocaleString(undefined, { minimumFractionDigits: 2 })}</p>
                        {i.change_pct === null ? null : <Delta value={i.change_pct} suffix="on the day" />}
                      </div>
                      {i.closes.length > 1 ? (
                        <div className="w-28">
                          <Sparkline values={i.closes} />
                        </div>
                      ) : null}
                    </div>
                  </Panel>
                ))}
              </div>
            ) : (
              <Panel>
                <p className="text-sm text-muted-foreground">Index prices couldn&apos;t be loaded right now.</p>
              </Panel>
            )}
            <Panel
              title="Headlines"
              description={m.news_live ? `Updated ${ago(m.generated_at)}` : undefined}
              actions={m.news_live ? null : <Tag tone="warning">Sample headlines: live feeds unavailable</Tag>}
            >
              <ul className="divide-y">
                {m.news.map((n) => (
                  <li key={n.id} className="grid gap-2 py-4 first:pt-0 last:pb-0 md:grid-cols-[1fr_auto] md:gap-8">
                    <div className="min-w-0 space-y-1">
                      <h3 className="text-pretty font-medium leading-snug">
                        {n.url ? (
                          <a href={n.url} target="_blank" rel="noopener noreferrer" className="hover:underline">
                            {n.headline} <ExternalLink className="mb-0.5 inline size-3.5 text-muted-foreground" aria-label="(opens in a new tab)" />
                          </a>
                        ) : (
                          n.headline
                        )}
                      </h3>
                      {n.summary ? <p className="line-clamp-2 max-w-prose text-sm text-muted-foreground">{n.summary}</p> : null}
                      <p className="text-xs text-muted-foreground">
                        {n.source} · {ago(n.published)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-start gap-1.5 md:max-w-48 md:justify-end">
                      <Tag tone={TONE[n.tone].tone}>{TONE[n.tone].label}</Tag>
                      {n.themes.map((t) => (
                        <Tag key={t}>{t}</Tag>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            </Panel>
          </div>
        )}
      </Loaded>
    </Page>
  );
}
