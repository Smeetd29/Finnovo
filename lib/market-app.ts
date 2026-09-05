import { Hono } from "hono";
import { authMiddleware, getAuthUserId } from "@/lib/hono-clerk";

import { inferMarketInsight, type MarketStance } from "@/lib/market-signals";
import { parseRssItems, type RssArticle } from "@/lib/rss-parse";

type IndexQuote = {
  symbol: string;
  name: string;
  price: number | null;
  changePct: number | null;
};

type NewsItem = {
  id: string;
  headline: string;
  summary: string;
  source: string;
  url: string;
  datetime: number;
  image: string | null;
  related: string[];
  stance: MarketStance;
  stanceRationale: string;
  focusAreas: string[];
};

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

const SAMPLE_INDICES: IndexQuote[] = [
  { symbol: "SPY", name: "S&P 500 (proxy)", price: null, changePct: 0.42 },
  { symbol: "QQQ", name: "Nasdaq 100 (proxy)", price: null, changePct: -0.18 },
  { symbol: "IWM", name: "Russell 2000 (proxy)", price: null, changePct: 0.31 },
];

const SAMPLE_NEWS: Omit<NewsItem, "stance" | "stanceRationale" | "focusAreas">[] = [
  {
    id: "sample-1",
    headline:
      "Major central bank holds rates steady, signals data-dependent path ahead",
    summary:
      "Policymakers emphasized watching inflation and labor data before the next move, leaving futures markets pricing a shallow easing cycle.",
    source: "Sample desk",
    url: "https://www.federalreserve.gov/",
    datetime: Math.floor(Date.now() / 1000) - 3600,
    image: null,
    related: [],
  },
  {
    id: "sample-2",
    headline:
      "Cloud software giant beats earnings expectations, raises full-year outlook",
    summary:
      "Enterprise demand for AI tooling helped margins; shares moved higher in extended trading as analysts issued upgrades.",
    source: "Sample desk",
    url: "https://www.sec.gov/edgar.shtml",
    datetime: Math.floor(Date.now() / 1000) - 7200,
    image: null,
    related: ["Example: mega-cap tech"],
  },
  {
    id: "sample-3",
    headline:
      "Oil slips as producers debate output levels amid softer demand signals",
    summary:
      "Brent and WTI both declined after inventory data; energy equities lagged the broader market.",
    source: "Sample desk",
    url: "https://www.eia.gov/",
    datetime: Math.floor(Date.now() / 1000) - 10800,
    image: null,
    related: ["Energy sector ETFs"],
  },
  {
    id: "sample-4",
    headline: "Regional bank faces regulatory probe over risk disclosures",
    summary:
      "Shares fell sharply; broader financial sector ETFs saw modest pressure as investors reassessed credit exposure.",
    source: "Sample desk",
    url: "https://www.fdic.gov/",
    datetime: Math.floor(Date.now() / 1000) - 14400,
    image: null,
    related: ["Financials", "Regional banks"],
  },
];

function enrichNews(
  raw: Omit<NewsItem, "stance" | "stanceRationale" | "focusAreas">[],
): NewsItem[] {
  return raw.map((item) => {
    const combined = `${item.headline} ${item.summary}`;
    const { stance, rationale, focusAreas } = inferMarketInsight(combined);
    const related =
      item.related.length > 0 ? item.related : focusAreas.slice(0, 2);
    return {
      ...item,
      related,
      stance,
      stanceRationale: rationale,
      focusAreas,
    };
  });
}

function rssToNewsItems(articles: RssArticle[]): Omit<
  NewsItem,
  "stance" | "stanceRationale" | "focusAreas"
>[] {
  return articles.map((a) => ({
    id: a.id,
    headline: a.headline,
    summary: a.summary,
    source: a.source,
    url: a.url,
    datetime: a.datetime,
    image: null,
    related: [],
  }));
}

async function fetchText(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "application/rss+xml, text/xml, */*" },
      next: { revalidate: 120 },
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

async function fetchPublicNews(): Promise<NewsItem[] | null> {
  const feeds: { url: string; label: string }[] = [
    {
      url: "https://feeds.finance.yahoo.com/rss/2.0/headline?s=^GSPC&region=US&lang=en-US",
      label: "Yahoo Finance",
    },
    {
      url: "https://feeds.finance.yahoo.com/rss/2.0/headline?s=^IXIC&region=US&lang=en-US",
      label: "Yahoo Finance",
    },
    {
      url: "https://feeds.bbci.co.uk/news/business/rss.xml",
      label: "BBC Business",
    },
  ];

  const merged: RssArticle[] = [];
  const seen = new Set<string>();

  for (const { url, label } of feeds) {
    const xml = await fetchText(url);
    if (!xml) continue;
    for (const a of parseRssItems(xml, label)) {
      const key = a.headline.toLowerCase().slice(0, 120);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(a);
    }
  }

  merged.sort((a, b) => b.datetime - a.datetime);
  const top = merged.slice(0, 18);
  if (top.length === 0) return null;
  return enrichNews(rssToNewsItems(top));
}

async function fetchYahooQuote(
  symbol: string,
): Promise<{ price: number; changePct: number } | null> {
  try {
    const u = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=5d`;
    const res = await fetch(u, {
      headers: { "User-Agent": UA },
      next: { revalidate: 60 },
    });
    if (!res.ok) return null;
    const j = (await res.json()) as {
      chart?: { result?: Array<{ meta?: Record<string, unknown> }> };
    };
    const meta = j.chart?.result?.[0]?.meta as
      | {
          regularMarketPrice?: number;
          chartPreviousClose?: number;
          previousClose?: number;
        }
      | undefined;
    if (!meta) return null;
    const price = meta.regularMarketPrice;
    const prev = meta.chartPreviousClose ?? meta.previousClose;
    if (typeof price !== "number" || typeof prev !== "number" || prev === 0) {
      return null;
    }
    const changePct = ((price - prev) / prev) * 100;
    return { price, changePct };
  } catch {
    return null;
  }
}

async function fetchStooqQuote(
  stooqSymbol: string,
): Promise<{ price: number; changePct: number } | null> {
  try {
    const u = `https://stooq.com/q/l/?s=${encodeURIComponent(stooqSymbol)}&f=sd2t2ohlcv&h&e=json`;
    const res = await fetch(u, {
      headers: { "User-Agent": UA },
      next: { revalidate: 60 },
    });
    if (!res.ok) return null;
    const j = (await res.json()) as {
      symbols?: Array<{ close?: number; open?: number }>;
    };
    const row = Array.isArray(j.symbols) ? j.symbols[0] : null;
    if (!row || typeof row.close !== "number") return null;
    const price = row.close;
    const open = typeof row.open === "number" ? row.open : price;
    const changePct = open !== 0 ? ((price - open) / open) * 100 : 0;
    return { price, changePct };
  } catch {
    return null;
  }
}

async function fetchIndexRow(
  yahoo: string,
  stooq: string,
  name: string,
): Promise<IndexQuote> {
  let y = await fetchYahooQuote(yahoo);
  if (!y) y = await fetchStooqQuote(stooq);
  if (!y) {
    return { symbol: yahoo, name, price: null, changePct: null };
  }
  return {
    symbol: yahoo,
    name,
    price: y.price,
    changePct: y.changePct,
  };
}

async function fetchPublicIndices(): Promise<IndexQuote[] | null> {
  const specs = [
    { yahoo: "SPY", stooq: "spy.us", name: "SPDR S&P 500 ETF" },
    { yahoo: "QQQ", stooq: "qqq.us", name: "Invesco QQQ Trust" },
    { yahoo: "IWM", stooq: "iwm.us", name: "iShares Russell 2000 ETF" },
  ];
  const rows = await Promise.all(
    specs.map((s) => fetchIndexRow(s.yahoo, s.stooq, s.name)),
  );
  if (rows.every((r) => r.price === null)) return null;
  return rows;
}

const app = new Hono()
  .basePath("/api/market")
  .get("/", authMiddleware, async (c) => {
  const userId = getAuthUserId(c);
  if (!userId) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  const [newsLive, indicesLive] = await Promise.all([
    fetchPublicNews(),
    fetchPublicIndices(),
  ]);

  const news = newsLive ?? enrichNews(SAMPLE_NEWS);
  const indices =
    indicesLive ??
    SAMPLE_INDICES.map((i) => ({ ...i }));

  const newsOk = Boolean(newsLive);
  const indicesOk = Boolean(indicesLive);

  return c.json({
    data: {
      source: newsOk || indicesOk ? "live" : "sample",
      feeds: {
        news: newsOk ? "public_rss" : "sample",
        indices: indicesOk ? "yahoo_or_stooq" : "sample",
      },
      generatedAt: new Date().toISOString(),
      indices,
      news,
    },
  });
});

export default app;
