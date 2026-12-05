import Link from "next/link";
import { requireMe, isAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Button, Empty, Field, Input, Notice, PageHeader, Panel, SectionTitle, Select, Tag } from "@/components/ui";
import { ActionForm } from "@/components/form";
import { LocalTime } from "@/components/local-time";
import { addNewsLink, deleteNewsLink, refreshFeeds } from "./actions";
import { parseRss, type Headline } from "./rss";
import { AutoRefresh } from "./auto-refresh";

export const metadata = { title: "News & Calendar" };

const CAL_URL = "https://nfs.faireconomy.media/ff_calendar_thisweek.json";
type Feed = { source: string; url: string };
const INDIA: Feed[] = [
  { source: "Economic Times", url: "https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms" },
  { source: "Mint", url: "https://www.livemint.com/rss/markets" },
];
const WORLD: Feed[] = [
  { source: "MarketWatch", url: "https://feeds.content.dowjones.io/public/rss/mw_topstories" },
  { source: "CNBC", url: "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100003114" },
];
// generic client name only; CNBC rejects requests without a browser-like agent
const HEADERS = { "User-Agent": "Mozilla/5.0 LeverageHQ" };
const CURRENCIES = ["USD", "EUR", "GBP", "JPY", "CAD", "AUD", "NZD", "CHF", "CNY", "All"];
// Headlines refresh every 30 minutes and the calendar every 4 hours; admins can force both with "Refresh now" (shared tag).
const FEED_CACHE = { revalidate: 4 * 60 * 60, tags: ["news-feeds"] };
const HEADLINE_CACHE = { revalidate: 30 * 60, tags: ["news-feeds"] };
const IMPACT_TONE = { High: "red", Medium: "orange", Low: "default", Holiday: "default" } as const;

type CalEvent = { title: string; country: string; date: string; impact: keyof typeof IMPACT_TONE; forecast: string; previous: string; actual?: string };

async function getCalendar(): Promise<{ events: CalEvent[]; fetchedAt: string } | null> {
  try {
    const res = await fetch(CAL_URL, { headers: HEADERS, next: FEED_CACHE });
    if (!res.ok) return null;
    const events = (await res.json()) as CalEvent[];
    if (!Array.isArray(events)) return null;
    const d = res.headers.get("date");
    return { events, fetchedAt: d ? new Date(d).toISOString() : new Date().toISOString() };
  } catch {
    return null;
  }
}

type News = { items: Headline[]; failed: string[]; fetchedAt: string | null };

async function getHeadlines(feeds: Feed[]): Promise<News> {
  const fetched: number[] = [];
  const results = await Promise.all(feeds.map(async (f) => {
    try {
      const res = await fetch(f.url, { headers: HEADERS, next: HEADLINE_CACHE });
      if (!res.ok) return null;
      // the cached response keeps its original Date header, so this is when the feed was really fetched
      const d = Date.parse(res.headers.get("date") ?? "");
      fetched.push(Number.isNaN(d) ? Date.now() : d);
      return parseRss(await res.text(), f.source);
    } catch {
      return null;
    }
  }));
  const items = results.flatMap((r) => r ?? []).sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "")).slice(0, 12);
  return { items, failed: feeds.filter((_, i) => !results[i]).map((f) => f.source), fetchedAt: fetched.length ? new Date(Math.min(...fetched)).toISOString() : null };
}

export default async function NewsPage({ searchParams }: PageProps<"/news">) {
  const me = await requireMe();
  const q = await searchParams;
  const ccy = CURRENCIES.includes(String(q.ccy)) ? String(q.ccy) : "USD";
  const db = await createClient();
  const [cal, india, world, links] = await Promise.all([
    getCalendar(),
    getHeadlines(INDIA),
    getHeadlines(WORLD),
    db.from("news_links").select("id, title, url, note, created_at").order("created_at", { ascending: false }).limit(30),
  ]);
  const admin = isAdmin(me);

  const events = (cal?.events ?? []).filter((e) => ccy === "All" || e.country === ccy);
  // group by the event's own calendar date (ISO carries the source offset); times render in the viewer's zone
  const days = new Map<string, CalEvent[]>();
  for (const e of events) days.set(e.date.slice(0, 10), [...(days.get(e.date.slice(0, 10)) ?? []), e]);

  return (
    <div className="flex flex-col gap-12">
      <AutoRefresh everyMs={5 * 60 * 1000} />
      <PageHeader eyebrow="News & Calendar" title="What moves markets this week.">
        {admin && <ActionForm action={refreshFeeds} submit="Refresh now" variant="secondary" small className="flex flex-col items-start gap-2" />}
      </PageHeader>

      <div className="grid gap-12 md:grid-cols-2">
        <HeadlineList id="india-h" title="Indian markets" feeds={INDIA} news={india} />
        <HeadlineList id="world-h" title="International" feeds={WORLD} news={world} />
      </div>

      <div className="grid gap-12 lg:grid-cols-[1.5fr_1fr]">
        <section aria-labelledby="calendar" className="min-w-0">
          <SectionTitle
            id="calendar"
            action={
              <form method="get" className="flex items-end gap-2">
                <label htmlFor="ccy" className="sr-only">Currency</label>
                <Select name="ccy" defaultValue={ccy} className="min-w-24 py-1.5">
                  {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </Select>
                <Button type="submit" small variant="secondary">Filter</Button>
              </form>
            }
          >
            Economic calendar
          </SectionTitle>
          {!cal ? (
            <Notice tone="error">The calendar feed didn’t respond. It refreshes every 4 hours, so try again later.</Notice>
          ) : !events.length ? (
            <Empty title={`No ${ccy === "All" ? "" : ccy + " "}events this week`}>Try another currency or “All”.</Empty>
          ) : (
            <div className="flex flex-col gap-8">
              {[...days].map(([day, list]) => (
                <div key={day}>
                  <h3 className="label mb-2"><LocalTime iso={list[0].date} format="date" /></h3>
                  <div className="overflow-x-auto">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th scope="col">Time</th><th scope="col">Event</th><th scope="col">Impact</th>
                          <th scope="col" className="r">Actual</th><th scope="col" className="r">Forecast</th><th scope="col" className="r">Previous</th>
                        </tr>
                      </thead>
                      <tbody>
                        {list.map((e, i) => (
                          <tr key={i}>
                            <td className="num whitespace-nowrap text-muted"><LocalTime iso={e.date} format="time" /></td>
                            <td>{e.title}{ccy === "All" && <span className="label ml-2">{e.country}</span>}</td>
                            <td><Tag tone={IMPACT_TONE[e.impact] ?? "default"}>{e.impact}</Tag></td>
                            <td className="r num">{e.actual || "—"}</td>
                            <td className="r num">{e.forecast || "—"}</td>
                            <td className="r num text-muted">{e.previous || "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          )}
          {cal && <p className="mt-4 text-sm text-muted">Source: Forex Factory weekly calendar feed · fetched <LocalTime iso={cal.fetchedAt} /> · refreshes every 4 hours</p>}
        </section>

        <div className="flex min-w-0 flex-col gap-12">

          <section aria-labelledby="picks">
            <SectionTitle id="picks">Club picks</SectionTitle>
            {links.error ? (
              <Notice tone="error">Club picks couldn’t load.</Notice>
            ) : links.data?.length ? (
              <ul className="divide-y divide-line border-y border-line">
                {links.data.map((l) => (
                  <li key={l.id} className="flex items-start justify-between gap-4 py-3">
                    <div className="min-w-0">
                      <a href={l.url} target="_blank" rel="noopener noreferrer" className="break-words hover:text-orange">{l.title}<span className="sr-only"> (opens in a new tab)</span></a>
                      {l.note && <p className="text-sm text-muted">{l.note}</p>}
                      <p className="label"><LocalTime iso={l.created_at} format="date" /></p>
                    </div>
                    {admin && <ActionForm action={deleteNewsLink.bind(null, l.id)} submit="Delete" variant="ghost" small confirm="Delete this link?" className="flex" quiet />}
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="No club picks yet">{admin ? "Add a link below." : "Admins share must-reads here."}</Empty>
            )}
            {admin && (
              <Panel as="div" className="mt-6">
                <ActionForm action={addNewsLink} submit="Add link">
                  <Field label="Title" name="title"><Input name="title" required minLength={2} maxLength={140} /></Field>
                  <Field label="Link" name="url"><Input name="url" type="url" required placeholder="https://" /></Field>
                  <Field label="Why it matters" name="note" hint="Optional, one line."><Input name="note" maxLength={500} /></Field>
                </ActionForm>
              </Panel>
            )}
          </section>
        </div>
      </div>

      <p className="border-t border-line pt-4 text-sm text-muted">
        Calendar and headlines come from third parties (Forex Factory, Economic Times, Mint, MarketWatch, CNBC) and may be delayed or incomplete. Nothing here is investment advice. <Link href="/league" className="underline hover:text-bone">Test your read in the Skill League.</Link>
      </p>
    </div>
  );
}

function HeadlineList({ id, title, feeds, news }: { id: string; title: string; feeds: Feed[]; news: News }) {
  return (
    <section aria-labelledby={id} className="min-w-0">
      <SectionTitle id={id}>{title}</SectionTitle>
      {news.failed.length > 0 && news.items.length > 0 && <p className="mb-3 text-sm text-muted">{news.failed.join(" and ")} didn’t load this time.</p>}
      {news.items.length ? (
        <ul className="divide-y divide-line border-y border-line">
          {news.items.map((h) => (
            <li key={h.link}>
              <a href={h.link} target="_blank" rel="noopener noreferrer" className="block py-3 hover:text-orange">
                <span className="block">{h.title}</span>
                <span className="label">{h.source}</span>{h.date && <span className="text-sm text-muted"> · <LocalTime iso={h.date} format="relative" /></span>}<span className="sr-only"> (opens in a new tab)</span>
              </a>
            </li>
          ))}
        </ul>
      ) : news.failed.length ? (
        <Notice tone="error">{news.failed.join(" and ")} didn’t respond. Try again in a few minutes.</Notice>
      ) : (
        <Empty title="No headlines right now" />
      )}
      <p className="mt-3 text-sm text-muted">From {feeds.map((f) => f.source).join(" and ")}{news.fetchedAt && <> · updated <LocalTime iso={news.fetchedAt} format="relative" /></>} · refreshes every 30 minutes</p>
    </section>
  );
}
