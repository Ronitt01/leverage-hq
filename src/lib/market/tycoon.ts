import "server-only";
import { createAdminClient } from "@/lib/supabase/server";
import { getInstruments, getNow } from "@/lib/market/data";
import { windowPnl, type Fill } from "./games-pure";

// Tycoon seasons: before a season starts each group claims one sector (first come). Over the season's replay days a
// group scores its members' average P&L on stocks in that sector, so the whole group has to play.

export type Season = { id: number; name: string; start_day: number; end_day: number };
const db = () => createAdminClient();

export async function latestSeason() {
  const { data, error } = await db().from("tycoon_seasons").select("id, name, start_day, end_day").order("id", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  return data as Season | null;
}

export async function picks(seasonId: number) {
  const { data, error } = await db().from("tycoon_picks").select("group_id, sector, picked_by").eq("season_id", seasonId);
  if (error) throw new Error(error.message);
  return data ?? [];
}

/**
 * P&L of each member in their group's sector over the season so far, rebuilt from filled orders and current holdings.
 * shortcut: demerger shares and IPO allotments in the sector are ignored; add them if a season ever spans one.
 */
export async function standings(season: Season, members: Map<string, string[]>, sectorOf: Map<string, string>) {
  const { now } = await getNow();
  const end = Math.min(season.end_day, now.completed);
  const out = new Map<string, number>(); // user -> paise
  if (end < season.start_day) return { end, pnl: out };
  const insts = await getInstruments();
  for (const [group, users] of members) {
    const ids = insts.filter((i) => i.sector === sectorOf.get(group)).map((i) => i.id);
    if (!ids.length || !users.length) continue;
    const [orders, pos, closes] = await Promise.all([
      db().from("market_orders").select("user_id, instrument_id, day, side, qty, fill_price, charges").eq("status", "filled").in("product", ["CNC", "MIS"])
        .in("user_id", users).in("instrument_id", ids).gte("day", season.start_day).limit(10000),
      db().from("market_positions").select("user_id, instrument_id, qty").in("product", ["CNC", "MIS"]).in("user_id", users).in("instrument_id", ids),
      db().from("market_daily").select("instrument_id, day, c").in("instrument_id", ids).in("day", [season.start_day - 1, end]),
    ]);
    for (const r of [orders, pos, closes]) if (r.error) throw new Error(r.error.message);
    const close = new Map((closes.data ?? []).map((c) => [`${c.instrument_id}:${c.day}`, Number(c.c)]));
    for (const u of users) {
      let sum = 0;
      for (const id of ids) {
        // shortcut: market_orders.day is the day placed; limit orders are day orders, so that is the fill day too
        const fills: Fill[] = (orders.data ?? []).filter((o) => o.user_id === u && o.instrument_id === id)
          .map((o) => ({ day: o.day, side: o.side as Fill["side"], qty: o.qty, price: o.fill_price ?? 0, charges: Number(o.charges ?? 0) }));
        const qtyNow = (pos.data ?? []).filter((p) => p.user_id === u && p.instrument_id === id).reduce((s, p) => s + p.qty, 0);
        if (!fills.length && !qtyNow) continue;
        const cEnd = close.get(`${id}:${end}`), cBefore = close.get(`${id}:${season.start_day - 1}`) ?? cEnd;
        if (cEnd == null) continue; // not trading on the last day (suspended or not listed yet)
        sum += windowPnl(fills, qtyNow, season.start_day, end, cBefore!, cEnd);
      }
      out.set(u, Math.round(sum));
    }
  }
  return { end, pnl: out };
}
