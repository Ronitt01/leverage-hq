// Pure maths for the market game modes (deal room, tycoon), shared by the server and games-pure.check.mjs.

/** Takeovers, Deal room and Tycoon show "Coming soon" and refuse every action until NEXT_PUBLIC_MARKET_GAMES=open (set at build time). */
export const GAMES_OPEN = process.env.NEXT_PUBLIC_MARKET_GAMES === "open";

// ---------------------------------------------------------------- deal room
/** The Monday (YYYY-MM-DD) of the week an IST date falls in: one deal a week, bids close at midnight IST on Sunday. */
export function weekOf(istDay: string) {
  const t = Date.parse(`${istDay}T00:00:00Z`);
  const dow = (new Date(t).getUTCDay() + 6) % 7; // Monday 0
  return new Date(t - dow * 86_400_000).toISOString().slice(0, 10);
}
export const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export const DEAL_SIZE = 10_000_000_000; // paise: the company is worth ₹10 crore at 100
export const DEBT_COST = 0.01; // interest on the borrowed part over the holding period
export const DEBTS = [0, 25, 50, 75] as const;

/**
 * A winning bid's result. price: % of today's value paid; debt: % of the price borrowed; exit: what the company is
 * worth at the end, on the same scale (100 = today). Equity can't lose more than it put in.
 */
export function dealResult(price: number, debt: number, exit: number) {
  const borrowed = (price * debt) / 100, equity = price - borrowed;
  const gain = Math.max(-equity, exit - borrowed * (1 + DEBT_COST) - equity);
  return { roe: gain / equity, profit: Math.round((gain / 100) * DEAL_SIZE) };
}

/** Paise the winner puts in from their takeover fund: the part of the price not borrowed. */
export const dealEquity = (price: number, debt: number) => Math.round(((price * (100 - debt)) / 100 / 100) * DEAL_SIZE);

/** Highest price wins; a tie goes to whoever bid first. */
export function winningBid<T extends { price: number; updated_at: string }>(bids: T[]) {
  return [...bids].sort((a, b) => b.price - a.price || a.updated_at.localeCompare(b.updated_at))[0] ?? null;
}

// ---------------------------------------------------------------- tycoon
export type Fill = { day: number; side: "buy" | "sell"; qty: number; price: number; charges: number };
/**
 * One member's P&L in one stock over days start..end, from their filled orders and today's holding:
 * money in and out of trades in the window, plus the holding at the end valued at end's close, minus the holding
 * they walked in with valued at the close before start.
 */
export function windowPnl(fills: Fill[], qtyNow: number, start: number, end: number, closeBefore: number, closeEnd: number) {
  const net = (f: Fill) => (f.side === "buy" ? f.qty : -f.qty);
  const qtyEnd = qtyNow - fills.filter((f) => f.day > end).reduce((s, f) => s + net(f), 0);
  const inside = fills.filter((f) => f.day >= start && f.day <= end);
  const qtyStart = qtyEnd - inside.reduce((s, f) => s + net(f), 0);
  const cash = inside.reduce((s, f) => s + (f.side === "sell" ? 1 : -1) * f.qty * f.price - f.charges, 0);
  return cash + qtyEnd * closeEnd - qtyStart * closeBefore;
}
