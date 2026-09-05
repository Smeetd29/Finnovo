export type MarketStance =
  | "constructive"
  | "neutral"
  | "cautious"
  | "monitor";

const POSITIVE = /\b(surge|rally|beat|record|upgrade|growth|expansion|bullish|profit|strong demand|breakthrough|deal|acquisition|optimism|optimistic)\b/i;
const NEGATIVE = /\b(cut|layoff|miss|lawsuit|fall|crash|concern|recession|inflation|downgrade|bearish|default|bankrupt|probe|fine|strike|war)\b/i;
const RATES = /\b(fed|interest rate|yield|treasury|bond|cpi|inflation data|jobs report|payroll)\b/i;
const TECH = /\b(ai|chip|semiconductor|cloud|software|apple|microsoft|google|meta|nvidia|tech)\b/i;
const ENERGY = /\b(oil|gas|opec|energy|crude|renewable|solar|wind)\b/i;
const FINANCIAL = /\b(bank|lending|credit|mortgage|financial sector|earnings)\b/i;

export function inferMarketInsight(text: string): {
  stance: MarketStance;
  rationale: string;
  focusAreas: string[];
} {
  const t = text.toLowerCase();
  const focusAreas: string[] = [];

  if (RATES.test(t)) focusAreas.push("Rate-sensitive assets (bonds, utilities, REITs)");
  if (TECH.test(t)) focusAreas.push("US / global technology equities & semiconductors");
  if (ENERGY.test(t)) focusAreas.push("Energy sector & commodities-linked exposure");
  if (FINANCIAL.test(t)) focusAreas.push("Financials (banks, insurers)");
  if (focusAreas.length === 0) {
    focusAreas.push("Broad market index funds (e.g. total market / world)");
  }

  const pos = POSITIVE.test(t);
  const neg = NEGATIVE.test(t);

  if (neg && !pos) {
    return {
      stance: "cautious",
      rationale:
        "Headline language skews toward risk or disappointment. Often warrants reviewing risk tolerance and position size—not panic selling.",
      focusAreas,
    };
  }
  if (pos && !neg) {
    return {
      stance: "constructive",
      rationale:
        "Headline language skews positive. Still align any action with your plan, time horizon, and diversification.",
      focusAreas,
    };
  }
  if (pos && neg) {
    return {
      stance: "monitor",
      rationale:
        "Mixed signals in the text. Useful context, but not a clear directional read—follow developments and fundamentals.",
      focusAreas,
    };
  }
  return {
    stance: "neutral",
    rationale:
      "No strong bullish or bearish keywords detected. Treat as context for research, not a trading trigger.",
    focusAreas,
  };
}
