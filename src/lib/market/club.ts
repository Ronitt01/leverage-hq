// Pure maths for the club features (crowd, theses, funds, bots), shared by the server and club.check.ts.
// No imports, so node can run the checks directly.

/** Below this many members in a stock, nothing about that stock's crowd is shown, so no one member can be singled out. */
export const MIN_CROWD = 3;

export type Crowd = { members: number; longs: number; shorts: number };
/** Members net long and net short in each stock (delivery and intraday added together per member). */
export function crowdOf(rows: { user_id: string; instrument_id: number; qty: number }[]) {
  const net = new Map<string, number>();
  for (const r of rows) net.set(`${r.instrument_id}|${r.user_id}`, (net.get(`${r.instrument_id}|${r.user_id}`) ?? 0) + r.qty);
  const out = new Map<number, Crowd>();
  for (const [k, q] of net) {
    if (!q) continue;
    const id = Number(k.split("|")[0]);
    const c = out.get(id) ?? { members: 0, longs: 0, shorts: 0 };
    c.members++;
    if (q > 0) c.longs++; else c.shorts++;
    out.set(id, c);
  }
  return out;
}

// ---------------------------------------------------------------- theses
export type Bar = { h: number; l: number; c: number };
export type Thesis = { side: "long" | "short"; entry: number; stop: number; target: number };
export type Outcome = { status: "open" | "target" | "stop" | "expired"; last: number | null; r: number | null };

/** Walks the bars since it was posted. The first touch of the stop or the target settles it (the stop, when one bar
 *  touches both); otherwise it expires at the last close once its last day is over. `r` is the result in units of
 *  risk (entry to stop): -1 at the stop, 2 for a target twice as far away. */
export function scoreThesis(t: Thesis, bars: Bar[], over: boolean): Outcome {
  const long = t.side === "long";
  const r = (px: number) => (long ? px - t.entry : t.entry - px) / Math.abs(t.entry - t.stop);
  for (const b of bars) {
    if (long ? b.l <= t.stop : b.h >= t.stop) return { status: "stop", last: t.stop, r: -1 };
    if (long ? b.h >= t.target : b.l <= t.target) return { status: "target", last: t.target, r: r(t.target) };
  }
  const last = bars.at(-1)?.c ?? null;
  return { status: over && last != null ? "expired" : "open", last, r: last == null ? null : r(last) };
}

/** A member's analysis record over settled theses: calls that made money, targets hit, average result in risk units. */
export function record(outcomes: Outcome[]) {
  const done = outcomes.filter((o) => o.status !== "open" && o.r != null);
  return {
    settled: done.length,
    right: done.filter((o) => o.r! > 0).length,
    targets: done.filter((o) => o.status === "target").length,
    avgR: done.length ? done.reduce((s, o) => s + o.r!, 0) / done.length : 0,
  };
}

// ---------------------------------------------------------------- funds
/** Unit price in paise: ₹100 at launch, then the manager's net worth (fees they were paid taken out) against launch. */
export const NAV_START = 10_000;
export const navOf = (baseWorth: number, worth: number, feesPaid: number) => Math.max(0, Math.round((NAV_START * (worth - feesPaid)) / baseWorth));

/** Taking everything out: the manager's fee is their cut of the profit over what was put in, nothing on a loss. */
export function fundExit(units: number, nav: number, cost: number, feePct: number) {
  const value = Math.round(units * nav);
  const fee = Math.max(0, Math.round(((value - cost) * feePct) / 100));
  return { value, fee, payout: value - fee };
}

/** Weekly winners in week order; true if the same member topped two weeks that follow each other. */
export function twoInARow(winners: { week_start: string; user_id: string | null }[], userId: string) {
  const weekMs = 7 * 86_400_000;
  return winners.some((w, i) => i > 0 && w.user_id === userId && winners[i - 1].user_id === userId
    && Date.parse(w.week_start) - Date.parse(winners[i - 1].week_start) === weekMs);
}

// ---------------------------------------------------------------- bots
export type Entry =
  | { kind: "cross"; fast: number; slow: number } // fast average crosses above the slow one; out when it crosses back
  | { kind: "rsi"; below: number }                 // RSI(14) falls below the level; out when it gets back over 70
  | { kind: "breakout"; days: number }             // closes above the highest high of the last N days
  | { kind: "dip"; pct: number };                  // closes down at least pct% on the day
export type BotRules = { universe: number[]; entry: Entry; stop: number; target: number; hold: number; size: number };

const int = (v: unknown, lo: number, hi: number, what: string) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < lo || n > hi) throw new Error(`${what} must be a whole number from ${lo} to ${hi}.`);
  return n;
};
/** Checks rules from a form or the database. Bots are rules only: there is no way to run a member's code. */
export function parseRules(raw: { universe: unknown[]; entry: Record<string, unknown>; stop: unknown; target: unknown; hold: unknown; size: unknown }): BotRules {
  const universe = [...new Set(raw.universe.map(Number))].filter((n) => Number.isInteger(n) && n > 0);
  if (universe.length < 1 || universe.length > 10) throw new Error("Pick 1 to 10 stocks for the bot to trade.");
  const e = raw.entry;
  let entry: Entry;
  if (e.kind === "cross") {
    entry = { kind: "cross", fast: int(e.fast, 2, 50, "The fast average"), slow: int(e.slow, 5, 200, "The slow average") };
    if (entry.fast >= entry.slow) throw new Error("The fast average needs fewer days than the slow one.");
  } else if (e.kind === "rsi") entry = { kind: "rsi", below: int(e.below, 5, 50, "The RSI level") };
  else if (e.kind === "breakout") entry = { kind: "breakout", days: int(e.days, 5, 120, "The breakout window") };
  else if (e.kind === "dip") entry = { kind: "dip", pct: int(e.pct, 1, 20, "The dip") };
  else throw new Error("Pick when the bot buys.");
  return {
    universe, entry,
    stop: int(raw.stop, 1, 50, "The stop-loss"), target: int(raw.target, 1, 100, "The target"),
    hold: int(raw.hold, 1, 60, "The most days held"), size: int(raw.size, 5, 50, "The size of each buy"),
  };
}

export type Daily = { day: number; o: number; h: number; l: number; c: number };
export type BotTrade = { id: number; in_day: number; out_day: number | null; qty: number; entry: number; exit: number | null; pnl: number | null; why: string | null };

/** Days of history a bot's signals look back over, so the server loads enough before it goes live. */
export const lookback = (r: BotRules) => (r.entry.kind === "cross" ? r.entry.slow : r.entry.kind === "breakout" ? r.entry.days : 15) + 1;

/**
 * A paper book run on daily bars from `start` to `end`, long only. A signal at one close buys at the next open; stops
 * and targets fill at their price (or the open, if it gaps through); a time exit or an exit signal sells at the close.
 * shortcut: costs are a flat `cost` of the money traded on each side, not the club's full charge table.
 */
export function runBot(r: BotRules, series: Map<number, Daily[]>, start: number, end: number, capital: number, cost = 0.001) {
  const at = new Map<number, Map<number, number>>(); // id -> day -> index
  for (const [id, s] of series) at.set(id, new Map(s.map((b, i) => [b.day, i])));
  const closes = (id: number, i: number, n: number) => series.get(id)!.slice(Math.max(0, i - n + 1), i + 1).map((b) => b.c);
  const sma = (id: number, i: number, n: number) => { const xs = closes(id, i, n); return xs.length < n ? null : xs.reduce((a, b) => a + b, 0) / n; };
  const rsi = (id: number, i: number) => {
    const xs = closes(id, i, 15);
    if (xs.length < 15) return null;
    let up = 0, down = 0;
    for (let k = 1; k < xs.length; k++) { const d = xs[k] - xs[k - 1]; if (d > 0) up += d; else down -= d; }
    return down === 0 ? 100 : 100 - 100 / (1 + up / down);
  };
  const signal = (id: number, i: number) => {
    const s = series.get(id)!, e = r.entry;
    if (e.kind === "cross") {
      const f = sma(id, i, e.fast), sl = sma(id, i, e.slow), f0 = sma(id, i - 1, e.fast), s0 = sma(id, i - 1, e.slow);
      return f != null && sl != null && f0 != null && s0 != null && f > sl && f0 <= s0;
    }
    if (e.kind === "rsi") { const x = rsi(id, i); return x != null && x < e.below; }
    if (e.kind === "breakout") return i >= e.days && s[i].c > Math.max(...s.slice(i - e.days, i).map((b) => b.h));
    return i >= 1 && s[i].c / s[i - 1].c - 1 <= -e.pct / 100;
  };
  const exitSignal = (id: number, i: number) => {
    const e = r.entry;
    if (e.kind === "cross") { const f = sma(id, i, e.fast), sl = sma(id, i, e.slow); return f != null && sl != null && f < sl; }
    if (e.kind === "rsi") { const x = rsi(id, i); return x != null && x > 70; }
    return false;
  };

  let cash = capital;
  const slots = Math.max(1, Math.floor(100 / r.size));
  const held = new Map<number, BotTrade>();
  const trades: BotTrade[] = [];
  let pending: number[] = [];
  const last = new Map<number, number>();
  const curve: { day: number; worth: number }[] = [];
  const sell = (t: BotTrade, px: number, day: number, why: string) => {
    const gross = t.qty * px;
    cash += gross - gross * cost;
    Object.assign(t, { out_day: day, exit: px, pnl: Math.round(gross - gross * cost - t.qty * t.entry * (1 + cost)), why });
    held.delete(t.id);
  };

  for (let day = start; day <= end; day++) {
    const worthBefore = cash + [...held.values()].reduce((s, t) => s + t.qty * (last.get(t.id) ?? t.entry), 0);
    for (const id of pending) {
      const i = at.get(id)?.get(day);
      if (i == null || held.has(id)) continue;
      const px = series.get(id)![i].o;
      const qty = Math.floor(Math.min(cash, (worthBefore * r.size) / 100) / (px * (1 + cost)));
      if (qty < 1) continue;
      cash -= qty * px * (1 + cost);
      const t: BotTrade = { id, in_day: day, out_day: null, qty, entry: px, exit: null, pnl: null, why: null };
      held.set(id, t);
      trades.push(t);
    }
    pending = [];
    for (const t of [...held.values()]) {
      const i = at.get(t.id)?.get(day);
      if (i == null) continue; // not trading today
      const b = series.get(t.id)![i];
      const stop = t.entry * (1 - r.stop / 100), target = t.entry * (1 + r.target / 100);
      if (b.o <= stop) sell(t, b.o, day, "stop");
      else if (b.l <= stop) sell(t, Math.round(stop), day, "stop");
      else if (b.o >= target) sell(t, b.o, day, "target");
      else if (b.h >= target) sell(t, Math.round(target), day, "target");
      else if (day - t.in_day + 1 >= r.hold) sell(t, b.c, day, "time");
      else if (exitSignal(t.id, i)) sell(t, b.c, day, "signal");
    }
    for (const id of r.universe) {
      const i = at.get(id)?.get(day);
      if (i == null) continue;
      last.set(id, series.get(id)![i].c);
      if (day < end && !held.has(id) && held.size + pending.length < slots && signal(id, i)) pending.push(id);
    }
    curve.push({ day, worth: Math.round(cash + [...held.values()].reduce((s, t) => s + t.qty * (last.get(t.id) ?? t.entry), 0)) });
  }
  let peak = capital, maxDrawdown = 0;
  for (const p of curve) { peak = Math.max(peak, p.worth); maxDrawdown = Math.max(maxDrawdown, 1 - p.worth / peak); }
  const closed = trades.filter((t) => t.pnl != null);
  return {
    worth: curve.at(-1)?.worth ?? capital, curve, trades, maxDrawdown,
    winRate: closed.length ? closed.filter((t) => t.pnl! > 0).length / closed.length : null,
  };
}
