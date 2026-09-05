import { useQuery } from "@tanstack/react-query";

import type { MarketStance } from "@/lib/market-signals";

export type MarketIndexQuote = {
  symbol: string;
  name: string;
  price: number | null;
  changePct: number | null;
};

export type MarketNewsItem = {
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

export type MarketInsightsData = {
  source: "live" | "sample";
  feeds?: {
    news: string;
    indices: string;
  };
  generatedAt: string;
  indices: MarketIndexQuote[];
  news: MarketNewsItem[];
};

export const useGetMarketInsights = () => {
  return useQuery({
    queryKey: ["market-insights"],
    queryFn: async () => {
      const response = await fetch("/api/market", { credentials: "same-origin" });

      if (!response.ok) {
        throw new Error("Failed to fetch market insights");
      }

      const json = (await response.json()) as { data: MarketInsightsData };
      return json.data;
    },
    staleTime: 60_000,
  });
};
