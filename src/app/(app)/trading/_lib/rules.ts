// Pure trading rules (no I/O) so they can be self-checked: node src/app/(app)/trading/_lib/rules.check.ts

export type Asset = { symbol: string; name: string; class: string; exchange: string; status: string; tradable: boolean };
export type Check = { ok: true } | { ok: false; reason: string };

export const ALLOWED_EXCHANGES = ["NYSE", "NASDAQ", "AMEX", "ARCA", "BATS"];
// shortcut: Alpaca's asset list has no reliable ETF/fund flag, so funds are caught by name; the admin blocklist covers misses. Upgrade if Alpaca adds an asset-type attribute.
const FUND_WORDS = /\b(ETF|ETN|FUND|TRUST|ISHARES|SPDR|PROSHARES|DIREXION|VANGUARD|INVESCO|WISDOMTREE|GLOBAL X|INDEX)\b/i;

export const SYMBOL_RE = /^[A-Z]{1,5}(\.[A-Z])?$/;
export const MARKET_BUFFER = 1.02; // market buys are checked at latest IEX price + 2%

export function checkAsset(a: Asset, blocklist: string[]): Check {
  if (a.class !== "us_equity") return { ok: false, reason: "Only US stocks can be traded in the club app." };
  if (a.status !== "active" || !a.tradable) return { ok: false, reason: `${a.symbol} is not currently tradable.` };
  if (!ALLOWED_EXCHANGES.includes(a.exchange)) return { ok: false, reason: `${a.symbol} trades on ${a.exchange}. Only stocks on major US exchanges are allowed (no OTC).` };
  if (blocklist.map((s) => s.toUpperCase()).includes(a.symbol.toUpperCase())) return { ok: false, reason: `${a.symbol} is on the club’s blocked list.` };
  if (FUND_WORDS.test(a.name)) return { ok: false, reason: `${a.symbol} looks like an ETF or fund. Only common stocks are allowed.` };
  return { ok: true };
}

export function checkQty(qty: number): Check {
  if (!Number.isInteger(qty) || qty < 1) return { ok: false, reason: "Quantity must be a whole number of shares, 1 or more." };
  if (qty > 1_000_000) return { ok: false, reason: "Quantity is too large." };
  return { ok: true };
}

/** Estimated cost of a buy; null when the price needed is missing. */
export function buyCost(qty: number, type: "market" | "limit", limitPrice: number | null, lastPrice: number | null) {
  if (type === "limit") return limitPrice && limitPrice > 0 ? qty * limitPrice : null;
  return lastPrice && lastPrice > 0 ? qty * lastPrice * MARKET_BUFFER : null;
}

export function checkBuyCash(cost: number | null, cash: number): Check {
  if (cost === null) return { ok: false, reason: "No current price is available, so the cash check can’t run. Use a limit order." };
  if (cost > cash) return { ok: false, reason: `Estimated cost $${cost.toFixed(2)} is more than your cash ($${cash.toFixed(2)}). Margin is not allowed.` };
  return { ok: true };
}

export function checkSell(qty: number, positionQty: number): Check {
  if (positionQty <= 0) return { ok: false, reason: "You don’t hold this stock. Short selling is not allowed." };
  if (qty > positionQty) return { ok: false, reason: `You hold ${positionQty} shares, so you can sell at most ${positionQty}.` };
  return { ok: true };
}

export type ThesisInput = { thesis: string; catalyst: string; horizon: string; risk: string; invalidation: string };
export function checkThesis(t: ThesisInput): Check {
  if (t.thesis.trim().length < 40) return { ok: false, reason: "Write at least 40 characters of thesis: why will this stock move?" };
  for (const [k, label] of [["catalyst", "Catalyst"], ["horizon", "Expected holding period"], ["risk", "Key risk"], ["invalidation", "Invalidation condition"]] as const)
    if (!t[k].trim()) return { ok: false, reason: `${label} is required.` };
  return { ok: true };
}
