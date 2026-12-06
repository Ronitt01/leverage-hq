import "server-only";
import { createAdminClient } from "@/lib/supabase/server";
import { all, getInstruments, getNow } from "./data";
import { crowdOf, MIN_CROWD } from "./club";
import { windowPnl, type Fill } from "./games-pure";
import { TIPSTERS, stamp, type TipsterKey } from "./whisper";
import { inrWhole, pct } from "./format";
import type { MarketNow } from "./clock";

// The crowd (how the club is positioned) and the floor report posted to #trades after every replay day.
// Only totals across at least MIN_CROWD members are ever shown; a shared trade is named because its owner posted it.

const db = () => createAdminClient();
type Row = { user_id: string; instrument_id: number; qty: number; product: string };
const positions = () => all<Row>((a, b) => db().from("market_positions").select("user_id, instrument_id, qty, product").in("product", ["CNC", "MIS"])
  .order("user_id").order("instrument_id").order("product").range(a, b));

/** Members long and short in each stock right now. Intraday positions only count while the market is open. */
export async function crowdNow(now: MarketNow) {
  const rows = await positions();
  return crowdOf(now.status === "open" ? rows : rows.filter((r) => r.product === "CNC"));
}

export type FloorReport = {
  day: number;
  movers: { id: number; move: number }[];
  traded: { id: number; fills: number; members: number } | null;
  crowded: { id: number; members: number; longs: number } | null;
  best: { id: number; pnl: number; members: number } | null;
  worst: { id: number; pnl: number; members: number } | null;
  shared: { name: string; id: number; side: "buy" | "sell"; move: number } | null;
  tips: { tipster: TipsterKey; id: number; up: boolean; move: number; right: boolean }[];
};

type OrderRow = { user_id: string; instrument_id: number; product: string; day: number; side: "buy" | "sell"; qty: number; fill_price: number; charges: number | null; shared_message_id: string | null };

/** Works out the report for a finished day from saved positions and fills.
 *  shortcut: accounts nobody has opened since the day ended haven't had that day's limit fills applied yet, so their part
 *  can be missing; fine for a club summary, rebuild from a full catch-up if it ever needs to be exact. */
async function build(day: number): Promise<FloorReport> {
  const [closes, fills, pos, tips] = await Promise.all([
    db().from("market_daily").select("instrument_id, day, c").in("day", [day - 1, day]),
    all<OrderRow>((a, b) => db().from("market_orders").select("user_id, instrument_id, product, day, side, qty, fill_price, charges, shared_message_id")
      .eq("status", "filled").in("product", ["CNC", "MIS"]).gte("day", day).order("id").range(a, b)),
    positions(),
    db().from("market_tips").select("tipster, instrument_id, up, base_price, resolves").eq("resolves", day),
  ]);
  if (closes.error) throw new Error(closes.error.message);
  const close = new Map((closes.data ?? []).map((r) => [`${r.instrument_id}:${r.day}`, Number(r.c)]));
  const c = (id: number, d: number) => close.get(`${id}:${d}`);

  const moves = [...new Set((closes.data ?? []).map((r) => r.instrument_id))]
    .flatMap((id) => (c(id, day) && c(id, day - 1) ? [{ id, move: c(id, day)! / c(id, day - 1)! - 1 }] : []))
    .sort((a, b) => b.move - a.move);
  const movers = [...moves.slice(0, 3).filter((m) => m.move > 0), ...moves.slice(-3).reverse().filter((m) => m.move < 0)];

  const today = fills.filter((f) => f.day === day);
  const busy = new Map<number, { fills: number; users: Set<string> }>();
  for (const f of today) {
    const b = busy.get(f.instrument_id) ?? { fills: 0, users: new Set() };
    b.fills++; b.users.add(f.user_id);
    busy.set(f.instrument_id, b);
  }
  const traded = [...busy].filter(([, b]) => b.users.size >= MIN_CROWD).sort((a, b) => b[1].fills - a[1].fills)[0];

  // delivery holdings at the close: today's holdings less delivery trades since
  const net = (f: OrderRow) => (f.side === "buy" ? f.qty : -f.qty);
  const held = pos.filter((p) => p.product === "CNC").map((p) => ({ ...p, qty: p.qty - fills.filter((f) => f.product === "CNC" && f.day > day && f.user_id === p.user_id && f.instrument_id === p.instrument_id).reduce((s, f) => s + net(f), 0) }));
  for (const f of fills) if (f.product === "CNC" && f.day > day && !pos.some((p) => p.product === "CNC" && p.user_id === f.user_id && p.instrument_id === f.instrument_id)) held.push({ user_id: f.user_id, instrument_id: f.instrument_id, product: "CNC", qty: -net(f) });
  const crowd = [...crowdOf(held)].filter(([, x]) => x.members >= MIN_CROWD).sort((a, b) => b[1].members - a[1].members)[0];

  // the club's money made or lost in each stock today, delivery and intraday together
  const pnl = new Map<number, { pnl: number; users: Set<string> }>();
  const keys = new Set([...pos.map((p) => `${p.user_id}|${p.instrument_id}`), ...fills.map((f) => `${f.user_id}|${f.instrument_id}`)]);
  for (const k of keys) {
    const [u, s] = k.split("|"), id = Number(s);
    const cd = c(id, day);
    if (cd == null) continue;
    const mine: Fill[] = fills.filter((f) => f.user_id === u && f.instrument_id === id)
      .map((f) => ({ day: f.day, side: f.side, qty: f.qty, price: f.fill_price, charges: Number(f.charges ?? 0) }));
    const qtyNow = pos.filter((p) => p.user_id === u && p.instrument_id === id).reduce((t, p) => t + p.qty, 0);
    const x = windowPnl(mine, qtyNow, day, day, c(id, day - 1) ?? cd, cd);
    if (!x) continue;
    const e = pnl.get(id) ?? { pnl: 0, users: new Set() };
    e.pnl += x; e.users.add(u);
    pnl.set(id, e);
  }
  const ranked = [...pnl].filter(([, e]) => e.users.size >= MIN_CROWD).sort((a, b) => b[1].pnl - a[1].pnl);
  const side = (e?: [number, { pnl: number; users: Set<string> }]) => (e ? { id: e[0], pnl: Math.round(e[1].pnl), members: e[1].users.size } : null);

  // the best call shared in #trades today: how far the price went its way by the close
  const calls = today.filter((f) => f.shared_message_id && c(f.instrument_id, day))
    .map((f) => ({ f, move: (f.side === "buy" ? 1 : -1) * (c(f.instrument_id, day)! / f.fill_price - 1) }))
    .filter((x) => x.move > 0).sort((a, b) => b.move - a.move);
  let shared: FloorReport["shared"] = null;
  if (calls[0]) {
    const { data: p } = await db().from("profiles").select("display_name").eq("id", calls[0].f.user_id).maybeSingle();
    if (p) shared = { name: p.display_name, id: calls[0].f.instrument_id, side: calls[0].f.side, move: calls[0].move };
  }

  return {
    day, movers,
    traded: traded ? { id: traded[0], fills: traded[1].fills, members: traded[1].users.size } : null,
    crowded: crowd ? { id: crowd[0], members: crowd[1].members, longs: crowd[1].longs } : null,
    best: (ranked[0]?.[1].pnl ?? 0) > 0 ? side(ranked[0]) : null,
    worst: (ranked.at(-1)?.[1].pnl ?? 0) < 0 ? side(ranked.at(-1)) : null,
    shared,
    tips: (tips.data ?? []).flatMap((t) => {
      const s = stamp({ up: t.up, base_price: Number(t.base_price), resolves: t.resolves }, day, c(t.instrument_id, day));
      return s.right == null ? [] : [{ tipster: t.tipster as TipsterKey, id: t.instrument_id, up: t.up, move: s.move!, right: s.right }];
    }),
  };
}

/** The report as a community post. */
export function reportText(r: FloorReport, code: (id: number) => string) {
  const up = r.movers.filter((m) => m.move > 0), down = r.movers.filter((m) => m.move < 0);
  const list = (xs: { id: number; move: number }[]) => xs.map((m) => `${code(m.id)} ${pct(m.move)}`).join(", ");
  const name = (k: TipsterKey) => TIPSTERS.find((t) => t.key === k)?.name ?? k;
  const body = [
    up.length ? `Up most: ${list(up)}.` : "",
    down.length ? `Down most: ${list(down)}.` : "",
    r.traded ? `Busiest with the club: ${code(r.traded.id)}, ${r.traded.fills} trades from ${r.traded.members} members.` : "",
    r.crowded ? `Most held into the close: ${code(r.crowded.id)}, by ${r.crowded.members} members.` : "",
    r.best ? `The club made the most on ${code(r.best.id)}: ${inrWhole(r.best.pnl)} across ${r.best.members} members.` : "",
    r.worst ? `And lost the most on ${code(r.worst.id)}: ${inrWhole(r.worst.pnl)} across ${r.worst.members} members.` : "",
    r.shared ? `Best call shared in #trades: ${r.shared.name}, ${r.shared.side === "buy" ? "buying" : "selling"} ${code(r.shared.id)}, ${pct(r.shared.move)} their way by the close.` : "",
    ...r.tips.map((t) => `${name(t.tipster)} said ${code(t.id)} would ${t.up ? "rise" : "fall"}. It ${t.move >= 0 ? "rose" : "fell"} ${pct(Math.abs(t.move)).slice(1)}: ${t.right ? "right" : "wrong"}.`),
  ].filter(Boolean);
  return [`Floor report, Day ${r.day}`, "", ...(body.length ? body : ["A quiet day on the floor."]), "", "Crowd and past reports: /market/floor"].join("\n");
}

/** Writes the report for the last finished day, once. Called after market pages render; whoever claims the row posts it. */
export async function ensureFloorReport() {
  const { now } = await getNow();
  const day = now.completed;
  if (day < 1) return;
  const { data: last } = await db().from("market_floor_reports").select("day").order("day", { ascending: false }).limit(1).maybeSingle();
  if (last && last.day >= day) return;
  const data = await build(day);
  const { data: claimed, error } = await db().from("market_floor_reports").upsert({ day, data }, { onConflict: "day", ignoreDuplicates: true }).select("day");
  if (error) throw new Error(error.message);
  if (!claimed?.length) return;
  const { data: ch } = await db().from("channels").select("id").eq("name", "trades").eq("archived", false).maybeSingle();
  if (!ch) return;
  const code = new Map((await getInstruments()).map((i) => [i.id, i.code]));
  const { data: msg } = await db().from("messages").insert({ channel_id: ch.id, author_id: null, body: reportText(data, (id) => code.get(id) ?? `#${id}`) }).select("id").single();
  if (msg) await db().from("market_floor_reports").update({ message_id: msg.id }).eq("day", day);
}

/** Past reports, newest first, and what the most crowded stock did the next day each time. */
export async function floorHistory(completed: number, n = 30) {
  const { data, error } = await db().from("market_floor_reports").select("day, data, message_id").order("day", { ascending: false }).limit(n);
  if (error) throw new Error(error.message);
  const reports = (data ?? []).map((r) => ({ ...(r.data as FloorReport), message_id: r.message_id as string | null }));
  const asks = reports.filter((r) => r.crowded && r.day + 1 <= completed);
  const { data: closes } = asks.length
    ? await db().from("market_daily").select("instrument_id, day, c").in("instrument_id", [...new Set(asks.map((r) => r.crowded!.id))]).in("day", [...new Set(asks.flatMap((r) => [r.day, r.day + 1]))])
    : { data: [] };
  const c = new Map((closes ?? []).map((x) => [`${x.instrument_id}:${x.day}`, Number(x.c)]));
  const after = asks.flatMap((r) => {
    const a = c.get(`${r.crowded!.id}:${r.day}`), b = c.get(`${r.crowded!.id}:${r.day + 1}`);
    return a && b ? [{ day: r.day, id: r.crowded!.id, members: r.crowded!.members, move: b / a - 1 }] : [];
  });
  return { reports, after };
}
