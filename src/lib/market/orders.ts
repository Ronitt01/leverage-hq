// Pure order maths shared by the engine and the order ticket. Prices in paise.
import type { Product, Side } from "./charges";

/** Market impact: a market order fills worse the bigger it is next to the stock's usual daily volume.
 *  Square-root law, about 0.2% at 1% of a day's volume, capped at 3%. Unknown volume: no impact. */
export function slip(px: number, qty: number, side: Side, adv: number | undefined) {
  if (!adv || adv <= 0 || qty <= 0) return px;
  const d = Math.round(px * Math.min(0.03, 0.02 * Math.sqrt(qty / adv)));
  return side === "buy" ? px + d : Math.max(1, px - d);
}

/** An intraday position after a fill. Quantity is signed: negative is short. `closed` shares realised `pnl`. */
export function misFill(pos: { qty: number; avg: number }, side: Side, qty: number, px: number) {
  const dir = side === "buy" ? 1 : -1;
  const closed = Math.sign(pos.qty) === -dir ? Math.min(Math.abs(pos.qty), qty) : 0;
  const opened = qty - closed;
  const pnl = (px - pos.avg) * closed * -dir; // a sell closes a long, a buy closes a short
  const next = pos.qty + dir * qty;
  const avg = next === 0 ? 0 : !opened ? pos.avg : closed ? px : (pos.avg * Math.abs(pos.qty) + px * opened) / (Math.abs(pos.qty) + opened);
  return { qty: next, avg, closed, opened, pnl };
}

/** Whether a resting order fires at price `px`. A sell stop fires on the way down, a buy stop (covering a short) on the way up;
 *  limits and targets fire once the price is at least as good as theirs. */
export const triggered = (type: string, side: Side, L: number, px: number) =>
  type === "stop" ? (side === "sell" ? px <= L : px >= L) : side === "sell" ? px >= L : px <= L;

/** A trailing stop follows the price by `trail`, and only ever towards it. */
export const trailed = (side: Side, L: number, px: number, trail: number) => (side === "sell" ? Math.max(L, px - trail) : Math.min(L, px + trail));

/** Which shares a sell or buy opens rather than closes. Intraday only: delivery never goes short. */
export const opening = (held: number, side: Side, qty: number) => Math.max(0, qty - Math.max(0, side === "buy" ? -held : held));

// ---------------------------------------------------------------- trade journal
export type JournalFill = { id: number; instrument_id: number; product: Product; side: Side; qty: number; fill_price: number; charges: number; day: number; reason: string | null; pnl: number | null };
export type Trade = { id: number; instrument_id: number; product: Product; short: boolean; qty: number; entry: number; exit: number; pnl: number; day: number; reason: string | null };

/** Every fill that closes shares is one trade. Uses the P&L stored when it filled; older fills without one are
 *  worked out by replaying average cost. Shares that arrived outside an order (IPO allotments, demergers) have no
 *  cost to replay, so selling those without a stored P&L is left out. */
export function journal(fills: JournalFill[]) {
  const pos = new Map<string, { qty: number; avg: number }>();
  const trades: Trade[] = [];
  let charges = 0;
  for (const f of [...fills].sort((a, b) => a.id - b.id)) {
    charges += f.charges;
    const k = `${f.instrument_id}:${f.product}`;
    const p = pos.get(k) ?? { qty: 0, avg: 0 };
    const m = misFill(p, f.side, f.qty, f.fill_price);
    const intraday = f.product === "MIS";
    // delivery never goes short, so a sell beyond what the replay knows about came from shares bought elsewhere
    pos.set(k, !intraday && m.qty < 0 ? { qty: 0, avg: 0 } : { qty: m.qty, avg: m.avg });
    const closed = intraday ? m.closed : f.side === "sell" ? f.qty : 0;
    if (!closed || (f.pnl == null && !intraday && p.qty < f.qty)) continue;
    const pnl = f.pnl ?? m.pnl;
    const short = intraday && f.side === "buy";
    trades.push({
      id: f.id, instrument_id: f.instrument_id, product: f.product, short, qty: closed, exit: f.fill_price,
      entry: short ? f.fill_price + pnl / closed : f.fill_price - pnl / closed, pnl, day: f.day, reason: f.reason,
    });
  }
  const sum = (xs: Trade[]) => xs.reduce((s, t) => s + t.pnl, 0);
  const wins = trades.filter((t) => t.pnl > 0), losses = trades.filter((t) => t.pnl < 0);
  const byPnl = [...trades].sort((a, b) => b.pnl - a.pnl);
  return {
    trades, charges, gross: sum(trades),
    wins: wins.length, losses: losses.length,
    winRate: trades.length ? wins.length / trades.length : null,
    avgWin: wins.length ? sum(wins) / wins.length : null,
    avgLoss: losses.length ? sum(losses) / losses.length : null,
    // rupees won for every rupee lost; above 1 makes money before charges
    profitFactor: losses.length ? sum(wins) / -sum(losses) : null,
    best: byPnl[0] ?? null, worst: byPnl.at(-1) ?? null,
  };
}
