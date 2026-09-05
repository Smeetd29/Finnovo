/** Minimal RSS/Atom item extraction — no extra dependencies. */

function stripCdata(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, "$1")
    .replace(/<[^>]+>/g, "")
    .trim();
}

function extractFirst(block: string, tag: string): string {
  const re = new RegExp(
    `<${tag}[^>\\s]*(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`,
    "i",
  );
  const m = block.match(re);
  if (!m) return "";
  return stripCdata(m[1]);
}

export type RssArticle = {
  id: string;
  headline: string;
  summary: string;
  source: string;
  url: string;
  datetime: number;
};

export function parseRssItems(xml: string, sourceLabel: string): RssArticle[] {
  const items: RssArticle[] = [];
  const re = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(xml)) !== null) {
    const block = m[1];
    const title = extractFirst(block, "title");
    const link = extractFirst(block, "link");
    const pubDate = extractFirst(block, "pubDate");
    const description = extractFirst(block, "description");
    if (!title || !link) continue;
    const t = pubDate ? Date.parse(pubDate) : NaN;
    const datetime = Number.isFinite(t)
      ? Math.floor(t / 1000)
      : Math.floor(Date.now() / 1000) - i * 60;
    items.push({
      id: `${sourceLabel}-${i}-${link.slice(-40)}`,
      headline: title,
      summary: description.slice(0, 400),
      source: sourceLabel,
      url: link,
      datetime,
    });
    i++;
  }
  return items;
}
