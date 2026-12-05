// Futures and options: contract keys, expiries, lot sizes, Black-Scholes prices and Greeks.
// Pure, so the server, the browser and the checks agree. Money in paise; Leverage 100 is in points x100,
// treated as paise (1 point = ₹1).

export const INDEX = 0; // underlying id of Leverage 100
export const INDEX_CODE = "LEV100";
export const MONTH = 20; // trading days between monthly expiries
export const WEEK = 5; // weekly index options
export const RATE = 0.065; // risk-free rate, per year
export const YEAR = 252; // trading days per year
const DAY_MINUTES = 375;
const LOT_VALUE = 15_000_000; // a lot is worth about ₹1.5 lakh when its series is listed
const MARGIN = { index: 0.12, stock: 0.18 }; // of contract value, like SPAN + exposure

export type Kind = "FUT" | "CE" | "PE";
export type Contract = { kind: Kind; u: number; expiry: number; strike: number | null };

export const keyOf = (c: Contract) => (c.kind === "FUT" ? `FUT:${c.u}:${c.expiry}` : `${c.kind}:${c.u}:${c.expiry}:${c.strike}`);
export function parseKey(k: string): Contract | null {
  const m = /^(FUT|CE|PE):(\d{1,4}):(\d{1,5})(?::(\d{1,12}))?$/.exec(k);
  if (!m) return null;
  const kind = m[1] as Kind;
  if ((kind === "FUT") !== (m[4] == null)) return null;
  return { kind, u: Number(m[2]), expiry: Number(m[3]), strike: m[4] == null ? null : Number(m[4]) };
}

const next = (day: number, every: number) => Math.ceil(day / every) * every;
/** Futures and stock options: the next two monthly expiries. */
export const monthlyExpiries = (day: number, total: number) => [next(day, MONTH), next(day, MONTH) + MONTH].filter((e) => e <= total);
/** Option expiries on offer: Leverage 100 also gets the next two weeklies. */
export function optionExpiries(u: number, day: number, total: number) {
  if (u !== INDEX) return monthlyExpiries(day, total);
  const w = next(day, WEEK);
  return [...new Set([w, w + WEEK, next(day, MONTH)])].filter((e) => e <= total).sort((a, b) => a - b);
}
export const tradable = (c: Contract, day: number, total: number) =>
  (c.kind === "FUT" ? monthlyExpiries(day, total) : optionExpiries(c.u, day, total)).includes(c.expiry);

/** Lot size is fixed per series from the close two months before expiry, so it never moves mid-series. */
export const lotDay = (expiry: number) => Math.max(1, expiry - 2 * MONTH - 1);
export function lotSize(px: number) {
  const raw = LOT_VALUE / px;
  const step = raw < 10 ? 1 : raw < 100 ? 5 : raw < 1000 ? 25 : 250;
  return Math.max(1, Math.round(raw / step) * step);
}

/** Strike spacing about 0.5% of the price, on a 1-2-2.5-5 ladder, at least 50 paise. */
export function strikeStep(px: number) {
  const raw = Math.max(50, px * 0.005);
  const p = 10 ** Math.floor(Math.log10(raw));
  for (const m of [5, 2.5, 2, 1]) if (m * p <= raw) return Math.round(m * p);
  return Math.round(p);
}
export function strikes(px: number, each = 10) {
  const step = strikeStep(px);
  const atm = Math.round(px / step) * step;
  const out: number[] = [];
  for (let i = -each; i <= each; i++) if (atm + i * step > 0) out.push(atm + i * step);
  return out;
}
/** A new position must sit on today's strike grid, within 25% of the price. */
export const validStrike = (k: number, px: number) => k > 0 && k % strikeStep(px) === 0 && Math.abs(k / px - 1) <= 0.25;

/** Years to expiry from a moment of a trading day; 0 at the close of expiry day. */
export const yearsLeft = (expiry: number, day: number, minute: number) => Math.max(0, expiry - day + (DAY_MINUTES - Math.min(DAY_MINUTES, minute)) / DAY_MINUTES) / YEAR;
export const futurePrice = (spot: number, T: number) => Math.round(spot * Math.exp(RATE * T));

/** Volatility from the last 20 daily closes (oldest first), annualised, with a premium; implied vol sits above realised. */
export function ivFromCloses(closes: number[]) {
  const r: number[] = [];
  for (let i = 1; i < closes.length; i++) if (closes[i] > 0 && closes[i - 1] > 0) r.push(Math.log(closes[i] / closes[i - 1]));
  if (r.length < 5) return 0.3;
  const mean = r.reduce((a, b) => a + b, 0) / r.length;
  const sd = Math.sqrt(r.reduce((a, b) => a + (b - mean) ** 2, 0) / (r.length - 1));
  return Math.min(0.9, Math.max(0.1, sd * Math.sqrt(YEAR) * 1.1));
}
/** Volatility smile: away from the money is dearer, and puts more than calls. */
export const smile = (base: number, spot: number, strike: number) => {
  const m = Math.log(strike / spot);
  return Math.max(0.05, base * (1 + 2.5 * m * m - 0.15 * m));
};

// standard normal
const pdf = (x: number) => Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);
function cdf(x: number) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const y = 1 - pdf(x) * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x >= 0 ? y : 1 - y;
}

export type Greeks = { price: number; delta: number; gamma: number; theta: number; vega: number; iv: number };
/**
 * Black-Scholes for a European option. price in paise (unrounded); delta per unit; gamma per ₹1 move;
 * theta in paise per trading day; vega in paise per 1 point of volatility.
 */
export function blackScholes(kind: "CE" | "PE", S: number, K: number, T: number, iv: number, r = RATE): Greeks {
  const call = kind === "CE";
  if (T <= 0 || iv <= 0) {
    const price = Math.max(0, call ? S - K : K - S);
    return { price, delta: price > 0 ? (call ? 1 : -1) : 0, gamma: 0, theta: 0, vega: 0, iv };
  }
  const sq = iv * Math.sqrt(T);
  const d1 = (Math.log(S / K) + (r + iv * iv / 2) * T) / sq;
  const d2 = d1 - sq;
  const disc = K * Math.exp(-r * T);
  const price = call ? S * cdf(d1) - disc * cdf(d2) : disc * cdf(-d2) - S * cdf(-d1);
  const thetaYear = -(S * pdf(d1) * iv) / (2 * Math.sqrt(T)) + (call ? -r * disc * cdf(d2) : r * disc * cdf(-d2));
  return {
    price: Math.max(0, price),
    delta: call ? cdf(d1) : cdf(d1) - 1,
    gamma: (pdf(d1) / (S * sq)) * 100, // S is in paise; per ₹1 move
    theta: thetaYear / YEAR,
    vega: (S * pdf(d1) * Math.sqrt(T)) / 100,
    iv,
  };
}

const tick = (p: number) => Math.max(5, Math.round(p / 5) * 5); // ₹0.05 ticks, never below one tick

/** The price of a contract at a moment: futures at spot plus carry, options at Black-Scholes with the smile. */
export function priceOf(c: Contract, spot: number, day: number, minute: number, ivBase: number) {
  const T = yearsLeft(c.expiry, day, minute);
  if (c.kind === "FUT") return futurePrice(spot, T);
  const g = blackScholes(c.kind, spot, c.strike!, T, smile(ivBase, spot, c.strike!));
  return T <= 0 ? Math.round(g.price) : tick(g.price);
}
export function greeksOf(c: Contract, spot: number, day: number, minute: number, ivBase: number): Greeks {
  if (c.kind === "FUT") return { price: futurePrice(spot, yearsLeft(c.expiry, day, minute)), delta: 1, gamma: 0, theta: 0, vega: 0, iv: 0 };
  return blackScholes(c.kind, spot, c.strike!, yearsLeft(c.expiry, day, minute), smile(ivBase, spot, c.strike!));
}

/**
 * Margin blocked per unit. Futures (long or short): a share of the contract value. Short options: today's
 * premium plus a share of the underlying, less how far out of the money it is (never below a third of that share).
 * Bought options need no margin: the premium is paid in full.
 */
export function marginPerUnit(c: Contract, qty: number, spot: number, mark: number) {
  const m = c.u === INDEX ? MARGIN.index : MARGIN.stock;
  if (c.kind === "FUT") return m * mark;
  if (qty > 0) return 0;
  const otm = c.kind === "CE" ? Math.max(0, c.strike! - spot) : Math.max(0, spot - c.strike!);
  return mark + Math.max(m * spot - otm, (m * spot) / 3);
}

/** "LEV100 2420 FUT", "BREATOR 2420 1450 CE" */
export function contractLabel(c: Contract, code: string) {
  return c.kind === "FUT" ? `${code} ${c.expiry} FUT` : `${code} ${c.expiry} ${(c.strike! / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })} ${c.kind}`;
}

export type Leg = { c: Contract; qty: number; avg: number };
/**
 * P&L of a set of legs on one underlying across a range of prices, in paise: "now" prices every leg at this
 * moment; "exp" at the close of the nearest expiry (expiring legs at intrinsic, later ones still priced).
 * Breakevens are where the expiry line crosses zero.
 */
export function payoff(legs: Leg[], spot: number, day: number, minute: number, iv: number, n = 81) {
  const ks = legs.flatMap((l) => (l.c.strike ? [l.c.strike] : []));
  const lo = Math.max(1, Math.min(spot * 0.85, ...ks.map((k) => k * 0.97)));
  const hi = Math.max(spot * 1.15, ...ks.map((k) => k * 1.03));
  const expDay = Math.min(...legs.map((l) => l.c.expiry));
  const xs = Array.from({ length: n }, (_, i) => lo + ((hi - lo) * i) / (n - 1));
  const at = (S: number, d: number, m: number) => legs.reduce((s, l) => s + (priceOf(l.c, S, d, m, iv) - l.avg) * l.qty, 0);
  const now = xs.map((S) => at(S, day, minute));
  const exp = xs.map((S) => at(S, expDay, DAY_MINUTES));
  const breakevens: number[] = [];
  for (let i = 1; i < n; i++) {
    const a = exp[i - 1], b = exp[i];
    if (a === 0 && i === 1) breakevens.push(xs[0]);
    if ((a < 0 && b >= 0) || (a > 0 && b <= 0)) breakevens.push(xs[i - 1] + ((xs[i] - xs[i - 1]) * a) / (a - b));
  }
  return { xs, now, exp, expDay, breakevens };
}
