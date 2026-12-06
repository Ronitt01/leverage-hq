import "server-only";
import { createAdminClient } from "@/lib/supabase/server";
import type { MarketNow } from "./clock";
import { getInstruments } from "./data";
import { TIPSTERS, stamp, type TipsterKey } from "./whisper";

export type WhisperTip = {
  id: number; tipster: TipsterKey; code: string; up: boolean; body: string; day: number; resolves: number;
  move: number | null; right: boolean | null; takers: number; mine: boolean;
};
export type Whisper = { tips: WhisperTip[]; record: Record<TipsterKey, { right: number; total: number }> };

/** The latest tips with their stamps and how many members acted on each (counts only, no names).
 *  Whether a tip was made true or fake never leaves this function. */
export async function whisper(userId: string, now: MarketNow): Promise<Whisper> {
  const db = createAdminClient();
  const record = Object.fromEntries(TIPSTERS.map((t) => [t.key, { right: 0, total: 0 }])) as Whisper["record"];
  const { data: rows, error } = await db.from("market_tips").select("id, tipster, instrument_id, up, body, day, minute, base_price, resolves").order("id", { ascending: false }).limit(40);
  if (error) throw new Error(error.message);
  if (!rows?.length) return { tips: [], record };

  const done = rows.filter((t) => now.completed >= t.resolves);
  const ids = [...new Set(rows.map((t) => t.instrument_id))];
  const [insts, closes, orders] = await Promise.all([
    getInstruments(),
    done.length
      ? db.from("market_daily").select("instrument_id, day, c").in("instrument_id", [...new Set(done.map((t) => t.instrument_id))]).in("day", [...new Set(done.map((t) => t.resolves))])
      : Promise.resolve({ data: [], error: null }),
    db.from("market_orders").select("user_id, instrument_id, side, day, filled_minute").eq("status", "filled").in("instrument_id", ids)
      .gte("day", Math.min(...rows.map((t) => t.day))).lte("day", Math.max(...rows.map((t) => t.resolves))),
  ]);
  if (closes.error) throw new Error(closes.error.message);
  if (orders.error) throw new Error(orders.error.message);
  const close = new Map((closes.data ?? []).map((r) => [`${r.instrument_id}:${r.day}`, Number(r.c)]));
  const code = new Map(insts.map((i) => [i.id, i.code]));

  const tips = rows.map((t): WhisperTip => {
    const s = stamp({ up: t.up, base_price: Number(t.base_price), resolves: t.resolves }, now.completed, close.get(`${t.instrument_id}:${t.resolves}`));
    if (s.right != null) { record[t.tipster as TipsterKey].total++; if (s.right) record[t.tipster as TipsterKey].right++; }
    // acting on it: buying a tip that said up, selling one that said down, after it was posted and before it resolved
    const took = (orders.data ?? []).filter((o) => o.instrument_id === t.instrument_id && o.side === (t.up ? "buy" : "sell") && o.day <= t.resolves
      && (o.day > t.day || (o.day === t.day && Number(o.filled_minute) >= Number(t.minute))));
    return {
      id: t.id, tipster: t.tipster as TipsterKey, code: code.get(t.instrument_id) ?? "", up: t.up, body: t.body, day: t.day, resolves: t.resolves,
      ...s, takers: new Set(took.map((o) => o.user_id)).size, mine: took.some((o) => o.user_id === userId),
    };
  });
  return { tips, record };
}
