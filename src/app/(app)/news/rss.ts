export type Headline = { title: string; link: string; date: string | null; source: string };

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decode(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, "") // titles occasionally carry inline markup
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) =>
      e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (ENT[e.toLowerCase()] ?? m))
    .replace(/\s+/g, " ")
    .trim();
}

const tag = (item: string, name: string) => item.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, "i"))?.[1];

/** shortcut: regex RSS 2.0 <item> reader, enough for the two fixed feeds; swap for a real XML parser if feeds are user-supplied. */
export function parseRss(xml: string, source: string): Headline[] {
  const out: Headline[] = [];
  for (const [, item] of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)) {
    const title = decode(tag(item, "title") ?? "");
    const link = decode(tag(item, "link") ?? "");
    if (!title || !/^https?:\/\//i.test(link)) continue; // only plain http(s) links reach an href
    const raw = tag(item, "pubDate") ?? tag(item, "dc:date");
    const t = raw ? Date.parse(decode(raw)) : NaN;
    out.push({ title, link, source, date: Number.isNaN(t) ? null : new Date(t).toISOString() });
  }
  return out;
}
