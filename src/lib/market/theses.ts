import "server-only";
import { createAdminClient } from "@/lib/supabase/server";
import { DAY_MINUTES, type MarketNow } from "./clock";
import { getInstruments, loadDay } from "./data";
import { settle } from "./engine";
import { record, scoreThesis, type Bar, type Outcome } from "./club";
import { resolvesOn } from "./whisper";
import { price as fmtPrice } from "./format";

// Trade theses: posted on a position that is live, then scored by the replay with no say from the poster.
// A record of calls, kept apart from profit, that other members can co-sign.

const db = () => createAdminClient();
const BAR = 5; // sim minutes per bar in a day file

export type ThesisRow = {
  id: number; user_id: string; instrument_id: number; side: "long" | "short"; entry: number; stop: number; target: number;
  reason: string; day: number; minute: number; ends: number; status: Outcome["status"]; r: number | null; last: number | null;
};
const COLS = "id, user_id, instrument_id, side, entry, stop, target, reason, day, minute, ends, status, r, last";

/** What a thesis has seen so far: 5-minute bars after it went up, daily bars for the days after, and today's finished bars. */
async function path(t: ThesisRow, now: MarketNow, daily: Map<string, Bar>) {
  const live = now.status === "open" ? now.day : null;
  const bars: Bar[] = [];
  const intraday = async (day: number, from: number, to: number) => {
    const d = await loadDay(day), i = t.instrument_id - 1;
    if (!(d.flags[i] & 1)) return;
    for (let s = from; s < Math.min(to, d.slots); s++) {
      const at = (i * d.slots + s) * 5;
      bars.push({ h: d.bars[at + 1], l: d.bars[at + 2], c: d.bars[at + 3] });
    }
  };
  const doneBars = (day: number) => (day === live ? Math.floor(now.minute / BAR) : Infinity);
  if (t.minute < DAY_MINUTES) await intraday(t.day, Math.ceil(t.minute / BAR), doneBars(t.day));
  for (let d = t.day + 1; d <= Math.min(t.ends, now.completed); d++) { const b = daily.get(`${t.instrument_id}:${d}`); if (b) bars.push(b); }
  if (live != null && live > t.day && live <= t.ends) await intraday(live, 0, doneBars(live));
  return bars;
}

/** Scores open theses up to now and saves the ones that have settled. */
async function settleTheses(rows: ThesisRow[], now: MarketNow) {
  const open = rows.filter((t) => t.status === "open");
  if (!open.length) return rows;
  const days = [...new Set(open.flatMap((t) => Array.from({ length: Math.max(0, Math.min(t.ends, now.completed) - t.day) }, (_, k) => t.day + 1 + k)))];
  const { data } = days.length
    ? await db().from("market_daily").select("instrument_id, day, h, l, c").in("instrument_id", [...new Set(open.map((t) => t.instrument_id))]).in("day", days)
    : { data: [] };
  const daily = new Map((data ?? []).map((b) => [`${b.instrument_id}:${b.day}`, { h: b.h, l: b.l, c: b.c }]));
  for (const t of open) {
    const o = scoreThesis(t, await path(t, now, daily), now.completed >= t.ends);
    Object.assign(t, o);
    if (o.status !== "open") await db().from("market_theses").update({ status: o.status, r: o.r, last: o.last }).eq("id", t.id).eq("status", "open");
  }
  return rows;
}

export async function theses(now: MarketNow, opts: { userId?: string; instrumentId?: number; limit?: number } = {}) {
  let q = db().from("market_theses").select(COLS).order("id", { ascending: false }).limit(opts.limit ?? 40);
  if (opts.userId) q = q.eq("user_id", opts.userId);
  if (opts.instrumentId) q = q.eq("instrument_id", opts.instrumentId);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  const rows = await settleTheses((data ?? []).map((t) => ({ ...t, minute: Number(t.minute) })) as ThesisRow[], now);
  const ids = rows.map((t) => t.id);
  const { data: cos } = ids.length ? await db().from("market_thesis_cosigns").select("thesis_id, user_id").in("thesis_id", ids) : { data: [] };
  return rows.map((t) => ({ ...t, cosigners: (cos ?? []).filter((c) => c.thesis_id === t.id).map((c) => c.user_id) }));
}

/** Everyone's record over settled theses, best average result first. */
export async function analysts() {
  const { data, error } = await db().from("market_theses").select("user_id, status, r").neq("status", "open");
  if (error) throw new Error(error.message);
  const by = new Map<string, Outcome[]>();
  for (const t of data ?? []) by.set(t.user_id, [...(by.get(t.user_id) ?? []), { status: t.status as Outcome["status"], last: null, r: t.r }]);
  return [...by].map(([user_id, outs]) => ({ user_id, ...record(outs) })).sort((a, b) => b.avgR - a.avgR || b.settled - a.settled);
}

export type ThesisInput = { instrument_id: number; stop: number; target: number; days: number; reason: string };

/** Only on a position held right now: the side and entry come from it, never from the form. */
export async function postThesis(userId: string, input: ThesisInput) {
  const { book, ctx } = await settle(userId);
  const { now } = ctx;
  if (now.status !== "open" && now.status !== "closed") throw new Error("Theses can go up while the replay is running.");
  const inst = (await getInstruments()).find((i) => i.id === input.instrument_id);
  if (!inst) throw new Error("Pick one of your positions.");
  const legs = [book.pos(inst.id, "CNC"), book.pos(inst.id, "MIS")].filter((p) => p && (now.status === "open" || p.product === "CNC"));
  const qty = legs.reduce((s, p) => s + p!.qty, 0);
  if (!qty) throw new Error(`You don't hold ${inst.code} right now. A thesis goes on a live position.`);
  const same = legs.filter((p) => Math.sign(p!.qty) === Math.sign(qty));
  const entry = Math.round(same.reduce((s, p) => s + Math.abs(p!.qty) * p!.avg_price, 0) / same.reduce((s, p) => s + Math.abs(p!.qty), 0));
  const side = qty > 0 ? "long" : "short";

  const { stop, target, days } = input;
  if (!Number.isInteger(stop) || !Number.isInteger(target) || stop <= 0 || target <= 0) throw new Error("Enter a stop-loss and a target.");
  if (side === "long" ? !(stop < entry && entry < target) : !(target < entry && entry < stop))
    throw new Error(side === "long" ? `You're long from ₹${fmtPrice(entry)}: the stop goes below that and the target above.` : `You're short from ₹${fmtPrice(entry)}: the stop goes above that and the target below.`);
  if (Math.abs(stop / entry - 1) > 0.5 || Math.abs(target / entry - 1) > 1) throw new Error("Keep the stop within 50% of your entry and the target within 100%.");
  if (!Number.isInteger(days) || days < 1 || days > 20) throw new Error("Pick a timeframe of 1 to 20 trading days.");
  const reason = input.reason.trim();
  if (reason.length < 10 || reason.length > 600) throw new Error("Give your reason in 10 to 600 characters.");

  const mine = await theses(now, { userId, instrumentId: inst.id, limit: 5 });
  if (mine.some((t) => t.status === "open")) throw new Error(`You already have a thesis playing out on ${inst.code}.`);
  const trading = now.status === "open";
  const { error } = await db().from("market_theses").insert({
    user_id: userId, instrument_id: inst.id, side, entry, stop, target, reason,
    day: now.day, minute: trading ? Math.round(now.minute * 1000) / 1000 : DAY_MINUTES, ends: resolvesOn(now.day, trading, days),
  });
  if (error) throw new Error(error.message);
  return `Thesis posted on ${inst.code}. The replay scores it from here.`;
}

export async function cosign(userId: string, id: number, now: MarketNow) {
  const { data } = await db().from("market_theses").select(COLS).eq("id", id);
  const [t] = await settleTheses((data ?? []).map((x) => ({ ...x, minute: Number(x.minute) })) as ThesisRow[], now);
  if (!t) throw new Error("That thesis is gone.");
  if (t.user_id === userId) throw new Error("You can't co-sign your own thesis.");
  if (t.status !== "open") throw new Error("That thesis has already played out.");
  const { error } = await db().from("market_thesis_cosigns").upsert({ thesis_id: id, user_id: userId }, { onConflict: "thesis_id,user_id", ignoreDuplicates: true });
  if (error) throw new Error(error.message);
  return "Co-signed.";
}
