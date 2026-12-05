// Standard chart indicators on closing prices. Each returns one value per input bar, null until it has
// enough history. Self-check: node src/lib/market/indicators.check.mjs
type V = (number | null)[];

export function sma(xs: number[], n: number): V {
  let sum = 0;
  return xs.map((x, i) => {
    sum += x - (i >= n ? xs[i - n] : 0);
    return i >= n - 1 ? sum / n : null;
  });
}

/** Exponential moving average, seeded with the simple average of the first n values. */
export function ema(xs: number[], n: number): V {
  const k = 2 / (n + 1);
  let prev: number | null = null;
  return xs.map((x, i) => {
    if (i < n - 1) return null;
    prev = prev === null ? xs.slice(0, n).reduce((a, b) => a + b, 0) / n : x * k + prev * (1 - k);
    return prev;
  });
}

/** Bollinger Bands: n-period SMA with bands m population standard deviations either side. */
export function bollinger(xs: number[], n = 20, m = 2) {
  const mid = sma(xs, n);
  const band = (sign: number): V => mid.map((avg, i) => {
    if (avg === null) return null;
    const win = xs.slice(i - n + 1, i + 1);
    const sd = Math.sqrt(win.reduce((s, x) => s + (x - avg) ** 2, 0) / n);
    return avg + sign * m * sd;
  });
  return { mid, upper: band(1), lower: band(-1) };
}

/** RSI with Wilder's smoothing, 0–100. */
export function rsi(xs: number[], n = 14): V {
  let gain = 0, loss = 0;
  return xs.map((x, i) => {
    if (i === 0) return null;
    const d = x - xs[i - 1];
    const g = Math.max(d, 0), l = Math.max(-d, 0);
    if (i <= n) { gain += g / n; loss += l / n; } else { gain = (gain * (n - 1) + g) / n; loss = (loss * (n - 1) + l) / n; }
    if (i < n) return null;
    return loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  });
}

/** MACD line (fast EMA − slow EMA), its signal EMA, and the histogram between them. */
export function macd(xs: number[], fast = 12, slow = 26, sig = 9) {
  const f = ema(xs, fast), s = ema(xs, slow);
  const line = xs.map((_, i) => (f[i] !== null && s[i] !== null ? f[i]! - s[i]! : null));
  const start = line.findIndex((v) => v !== null);
  const signal: V = start < 0 ? line.map(() => null) : [...line.slice(0, start), ...ema(line.slice(start) as number[], sig)];
  return { line, signal, hist: line.map((v, i) => (v !== null && signal[i] !== null ? v - signal[i]! : null)) };
}

/** Session VWAP from typical price (high + low + close) / 3, weighted by volume. */
export function vwap(bars: { h: number; l: number; c: number; v: number }[]): V {
  let pv = 0, vol = 0;
  return bars.map((b) => {
    pv += ((b.h + b.l + b.c) / 3) * b.v;
    vol += b.v;
    return vol ? pv / vol : null;
  });
}
