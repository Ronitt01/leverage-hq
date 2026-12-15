import "server-only";
import { createAdminClient } from "@/lib/supabase/server";
import { all } from "./data";
import { START_CASH, episodeOf, type Episode } from "./history-episodes";
import { inr } from "./format";

// History lessons, played a day at a time: you see each day's close, trade at it, then move on.
// No charges and no shorting; nothing here touches the replay or its leaderboards.

export type Bar = { d: string; o: number; h: number; l: number; c: number };
export type Lesson = { e: Episode; dates: string[]; first: number; bars: Map<string, Bar[]> };
export type Trade = { step: number; sym: string; side: "buy" | "sell"; qty: number; price: number };
export type Run = { step: number; cash: number; holdings: Record<string, number>; trades: Trade[]; finished: boolean; updated_at: string };

const db = () => createAdminClient();
const lessons = new Map<string, Promise<Lesson | null>>();

/** The lesson's bars; every stock has a bar on every date (the data build checks it). Null until the data is loaded. */
export function lesson(slug: string) {
  const e = episodeOf(slug);
  if (!e) return Promise.resolve(null);
  let p = lessons.get(slug);
  if (!p) {
    p = all<Bar & { sym: string }>((a, b) => db().from("market_history_bars").select("sym, d, o, h, l, c").eq("episode", slug).order("sym").order("d").range(a, b))
      .then((rows) => {
        if (!rows.length) { lessons.delete(slug); return null; }
        const bars = new Map<string, Bar[]>();
        for (const r of rows) {
          const list = bars.get(r.sym) ?? [];
          list.push({ d: r.d, o: r.o, h: r.h, l: r.l, c: r.c });
          bars.set(r.sym, list);
        }
        const dates = bars.get(e.stocks[0].sym)!.map((b) => b.d);
        return { e, dates, first: dates.indexOf(e.start), bars };
      });
    p.catch(() => lessons.delete(slug));
    lessons.set(slug, p);
  }
  return p;
}

export const days = (l: Lesson) => l.dates.length - l.first;
export const close = (l: Lesson, sym: string, i: number) => l.bars.get(sym)![i].c;
export const worth = (l: Lesson, r: Pick<Run, "cash" | "holdings">, i: number) =>
  r.cash + Object.entries(r.holdings).reduce((s, [sym, q]) => s + q * close(l, sym, i), 0);
/** What an equal split across the lesson's stocks, bought on day one, made by day i. */
export const basket = (l: Lesson, i: number) =>
  l.e.stocks.reduce((s, x) => s + close(l, x.sym, i) / close(l, x.sym, l.first), 0) / l.e.stocks.length - 1;

const shape = (r: Record<string, unknown>): Run => ({
  step: Number(r.step), cash: Number(r.cash), holdings: r.holdings as Record<string, number>, trades: r.trades as Trade[],
  finished: Boolean(r.finished), updated_at: String(r.updated_at),
});

export async function getRun(userId: string, slug: string) {
  const { data } = await db().from("market_history_runs").select("step, cash, holdings, trades, finished, updated_at").eq("user_id", userId).eq("episode", slug).maybeSingle();
  return data ? shape(data) : null;
}

export async function myRuns(userId: string) {
  const { data } = await db().from("market_history_runs").select("episode, step, cash, holdings, trades, finished, updated_at").eq("user_id", userId);
  return new Map((data ?? []).map((r) => [r.episode as string, shape(r)]));
}

export async function startRun(userId: string, slug: string) {
  if (!(await lesson(slug))) throw new Error("This lesson isn’t loaded yet. Ask an admin.");
  const now = new Date().toISOString();
  const { error } = await db().from("market_history_runs").upsert({
    user_id: userId, episode: slug, step: 0, cash: START_CASH, holdings: {}, trades: [], finished: false, started_at: now, updated_at: now,
  });
  if (error) throw new Error(error.message);
}

/** Saves a change only if nothing else changed the run since it was read (a double click, a second tab). */
async function save(userId: string, slug: string, prev: Run, next: Partial<Run>) {
  const { data, error } = await db().from("market_history_runs").update({ ...next, updated_at: new Date().toISOString() })
    .eq("user_id", userId).eq("episode", slug).eq("updated_at", prev.updated_at).select("step");
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error("That lesson changed in another tab. Reload and try again.");
}

async function live(userId: string, slug: string) {
  const l = await lesson(slug);
  const r = await getRun(userId, slug);
  if (!l || !r) throw new Error("Start the lesson first.");
  if (r.finished) throw new Error("This lesson is over. Play it again to trade.");
  return { l, r, i: l.first + r.step };
}

export async function trade(userId: string, slug: string, sym: string, side: "buy" | "sell", qty: number) {
  const { l, r, i } = await live(userId, slug);
  const stock = l.e.stocks.find((s) => s.sym === sym);
  if (!stock) throw new Error("Pick a stock from this lesson.");
  if (!Number.isInteger(qty) || qty < 1) throw new Error("Enter a whole number of shares.");
  const price = close(l, sym, i), held = r.holdings[sym] ?? 0;
  if (side === "buy" && qty * price > r.cash) throw new Error(`That costs ${inr(qty * price)}. You have ${inr(r.cash)}.`);
  if (side === "sell" && qty > held) throw new Error(`You hold ${held} ${stock.name} shares.`);
  const holdings = { ...r.holdings, [sym]: held + (side === "buy" ? qty : -qty) };
  if (!holdings[sym]) delete holdings[sym];
  await save(userId, slug, r, {
    cash: r.cash + (side === "buy" ? -1 : 1) * qty * price, holdings,
    trades: [...r.trades, { step: r.step, sym, side, qty, price }],
  });
  return `${side === "buy" ? "Bought" : "Sold"} ${qty} ${stock.name} at ${inr(price)}.`;
}

export async function advance(userId: string, slug: string) {
  const { l, r } = await live(userId, slug);
  await save(userId, slug, r, r.step + 1 >= days(l) ? { finished: true } : { step: r.step + 1 });
}
