"""Public headlines and index quotes, with a clearly labelled offline sample."""

import logging
import re
import time
from concurrent.futures import ThreadPoolExecutor
from email.utils import parsedate_to_datetime
from html import unescape

import httpx
from defusedxml import ElementTree
from django.core.cache import cache

log = logging.getLogger(__name__)

HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; finance-dashboard/1.0)"}
FEEDS = [
    ("https://feeds.finance.yahoo.com/rss/2.0/headline?s=%5EGSPC&region=US&lang=en-US", "Yahoo Finance"),
    ("https://feeds.finance.yahoo.com/rss/2.0/headline?s=%5EIXIC&region=US&lang=en-US", "Yahoo Finance"),
    ("https://feeds.bbci.co.uk/news/business/rss.xml", "BBC Business"),
]
INDICES = [
    ("SPY", "S&P 500 (SPDR ETF)"),
    ("QQQ", "Nasdaq 100 (Invesco ETF)"),
    ("IWM", "Russell 2000 (iShares ETF)"),
]
CACHE_KEY = "market-insights-v1"

POSITIVE = re.compile(
    r"\b(surges?|rall(?:y|ies)|beats?|record|upgrades?|growth|expansion|bullish|profits?|strong demand|breakthrough|optimis(?:m|tic))\b",
    re.I,
)
NEGATIVE = re.compile(
    r"\b(cuts?|layoffs?|miss(?:es)?|lawsuit|falls?|crash|concerns?|recession|inflation|downgrades?|bearish|default|bankrupt(?:cy)?|probe|fined?|strikes?|war)\b",
    re.I,
)
THEMES = [
    (re.compile(r"\b(fed|interest rates?|yields?|treasury|bonds?|cpi|jobs report|payrolls?)\b", re.I), "Rates & bonds"),
    (re.compile(r"\b(ai|chips?|semiconductors?|cloud|software|apple|microsoft|google|meta|nvidia|tech)\b", re.I), "Technology"),
    (re.compile(r"\b(oil|gas|opec|energy|crude|renewables?|solar|wind)\b", re.I), "Energy"),
    (re.compile(r"\b(banks?|lending|credit|mortgages?|earnings)\b", re.I), "Financials"),
]
TAG = re.compile(r"<[^>]+>")


def tone(text: str) -> tuple[str, list[str]]:
    up, down = bool(POSITIVE.search(text)), bool(NEGATIVE.search(text))
    label = {(1, 0): "positive", (0, 1): "cautious", (1, 1): "mixed"}.get((up, down), "neutral")
    return label, [name for pattern, name in THEMES if pattern.search(text)] or ["Broad market"]


def clean(text: str | None) -> str:
    return unescape(TAG.sub("", text or "")).strip()


def parse_feed(xml: bytes, source: str) -> list[dict]:
    items = []
    for node in ElementTree.fromstring(xml).iter("item"):
        title, link = clean(node.findtext("title")), (node.findtext("link") or "").strip()
        # Feed content is untrusted: only plain web links may become hrefs.
        if not title or not link.startswith(("https://", "http://")):
            continue
        try:
            published = int(parsedate_to_datetime(node.findtext("pubDate") or "").timestamp())
        except (TypeError, ValueError):
            continue
        items.append(
            {
                "headline": title[:300],
                "summary": clean(node.findtext("description"))[:400],
                "source": source,
                "url": link,
                "published": published,
            }
        )
    return items


def fetch_feed(client: httpx.Client, feed: tuple[str, str]) -> list[dict]:
    url, source = feed
    try:
        response = client.get(url)
        response.raise_for_status()
        return parse_feed(response.content, source)
    except (httpx.HTTPError, ElementTree.ParseError, ValueError) as exc:
        log.warning("feed %s unavailable: %s", source, exc)
        return []


def fetch_quote(client: httpx.Client, index: tuple[str, str]) -> dict:
    symbol, name = index
    row = {"symbol": symbol, "name": name, "price": None, "change_pct": None, "closes": []}
    try:
        response = client.get(
            f"https://query1.finance.yahoo.com/v8/finance/chart/{symbol}",
            params={"interval": "1d", "range": "1mo"},
        )
        response.raise_for_status()
        result = response.json()["chart"]["result"][0]
        closes = [round(c, 2) for c in result["indicators"]["quote"][0]["close"] if c]
        price = result["meta"]["regularMarketPrice"]
        # The last daily bar is the current session, so compare with the one before.
        row |= {
            "price": round(price, 2),
            "closes": closes,
            "change_pct": round((price / closes[-2] - 1) * 100, 2) if len(closes) > 1 else None,
        }
    except (httpx.HTTPError, KeyError, IndexError, TypeError, ValueError) as exc:
        log.warning("quote %s unavailable: %s", symbol, exc)
    return row


def sample_news() -> list[dict]:
    now = int(time.time())
    rows = [
        ("Major central bank holds rates steady, signals data-dependent path ahead", "Policymakers emphasized watching inflation and labor data before the next move."),
        ("Cloud software giant beats earnings expectations, raises full-year outlook", "Enterprise demand for AI tooling helped margins."),
        ("Oil slips as producers debate output levels amid softer demand signals", "Energy equities lagged the broader market."),
    ]
    return [
        {"headline": h, "summary": s, "source": "Sample", "url": None, "published": now - 3600 * (i + 1)}
        for i, (h, s) in enumerate(rows)
    ]


def load() -> dict:
    cached = cache.get(CACHE_KEY)
    if cached:
        return cached
    with httpx.Client(headers=HEADERS, timeout=6, follow_redirects=True) as client:
        with ThreadPoolExecutor(max_workers=6) as pool:
            feeds = pool.map(lambda f: fetch_feed(client, f), FEEDS)
            quotes = pool.map(lambda i: fetch_quote(client, i), INDICES)
            news, indices = [a for f in feeds for a in f], list(quotes)

    seen, unique = set(), []
    for item in sorted(news, key=lambda a: -a["published"]):
        key = item["headline"].lower()
        if key not in seen:
            seen.add(key)
            unique.append(item)
    live = bool(unique)
    articles = unique[:18] if live else sample_news()
    for number, item in enumerate(articles):
        item["id"] = number
        item["tone"], item["themes"] = tone(f"{item['headline']} {item['summary']}")
    data = {
        "news_live": live,
        "quotes_live": any(q["price"] is not None for q in indices),
        "generated_at": int(time.time()),
        "indices": indices,
        "news": articles,
    }
    # Retry soon if the network was down; otherwise spare the public feeds.
    cache.set(CACHE_KEY, data, 180 if live else 20)
    return data
