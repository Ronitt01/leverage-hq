// Day files and the price path inside a 5-minute bar. Pure, so the checks can run it directly.
// Layout (little-endian), written by the offline build:
//   "LV01" | u32 day | u16 n | u16 slots | u32 index prev close (x100)
//   | n x i32 prev close | n x u8 flags (1 listed today, 2 in Leverage 100 today)
//   | n x slots x (i32 open, high, low, close, volume); prices in paise

export type DayData = {
  day: number;
  n: number;
  slots: number;
  indexPrev: number; // x100
  prevClose: Int32Array;
  flags: Uint8Array;
  bars: Int32Array;
};

export function parseDay(buf: Uint8Array): DayData {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (String.fromCharCode(buf[0], buf[1], buf[2], buf[3]) !== "LV01") throw new Error("Not a market day file.");
  const day = v.getUint32(4, true), n = v.getUint16(8, true), slots = v.getUint16(10, true), indexPrev = v.getUint32(12, true);
  const head = 16 + n * 5;
  if (buf.byteLength !== head + n * slots * 20) throw new Error("Market day file is the wrong size.");
  // aligned copies; Uint8Array's slice copies even when buf is a Node Buffer (whose own slice is a view)
  const copy = (from: number, bytes: number) => Uint8Array.prototype.slice.call(buf, from, from + bytes).buffer;
  return {
    day, n, slots, indexPrev,
    prevClose: new Int32Array(copy(16, n * 4)),
    flags: new Uint8Array(copy(16 + n * 4, n)),
    bars: new Int32Array(copy(head, n * slots * 20)),
  };
}

const BAR = 5; // sim minutes per bar

/** The bar's path: open -> nearer extreme -> other extreme -> close, each leg a third of the bar. */
function along(o: number, h: number, l: number, c: number, f: number) {
  const [p1, p2] = c >= o ? [l, h] : [h, l];
  if (f < 1 / 3) return o + (p1 - o) * f * 3;
  if (f < 2 / 3) return p1 + (p2 - p1) * (f - 1 / 3) * 3;
  return p2 + (c - p2) * (f - 2 / 3) * 3;
}

const listed = (d: DayData, i: number) => (d.flags[i] & 1) === 1;

/** Price in paise of instrument index i (id - 1) at a sim minute, or null if it isn't trading that day. */
export function priceAt(d: DayData, i: number, minute: number): number | null {
  if (!listed(d, i)) return null;
  const m = Math.max(0, minute);
  const b = Math.min(d.slots - 1, Math.floor(m / BAR));
  const at = (i * d.slots + b) * 5;
  if (m >= d.slots * BAR) return d.bars[at + 3];
  return Math.round(along(d.bars[at], d.bars[at + 1], d.bars[at + 2], d.bars[at + 3], (m - b * BAR) / BAR));
}

/** Open, high, low, last and volume so far today, using only what has already happened. */
export function sessionSoFar(d: DayData, i: number, minute: number) {
  if (!listed(d, i)) return null;
  const m = Math.min(Math.max(0, minute), d.slots * BAR);
  const full = Math.min(d.slots, Math.floor(m / BAR));
  const base = i * d.slots * 5;
  let hi = -Infinity, lo = Infinity, vol = 0;
  for (let b = 0; b < full; b++) {
    hi = Math.max(hi, d.bars[base + b * 5 + 1]);
    lo = Math.min(lo, d.bars[base + b * 5 + 2]);
    vol += d.bars[base + b * 5 + 4];
  }
  const last = priceAt(d, i, m)!;
  if (full < d.slots) {
    const at = base + full * 5, f = (m - full * BAR) / BAR;
    const [o, h, l, c] = [d.bars[at], d.bars[at + 1], d.bars[at + 2], d.bars[at + 3]];
    const seen = [o, last, ...(f >= 1 / 3 ? [c >= o ? l : h] : []), ...(f >= 2 / 3 ? [c >= o ? h : l] : [])];
    hi = Math.max(hi, ...seen);
    lo = Math.min(lo, ...seen);
    vol += Math.round(d.bars[at + 4] * f);
  }
  return { open: d.bars[base], high: hi, low: lo, last, volume: vol };
}

/** Intraday candles up to `minute`; the last one is cut at the current moment. */
export function candlesSoFar(d: DayData, i: number, minute: number) {
  if (!listed(d, i)) return [];
  const m = Math.min(Math.max(0, minute), d.slots * BAR);
  const out: { slot: number; o: number; h: number; l: number; c: number; v: number }[] = [];
  const base = i * d.slots * 5;
  const full = Math.min(d.slots, Math.floor(m / BAR));
  for (let b = 0; b < full; b++) {
    const at = base + b * 5;
    out.push({ slot: b, o: d.bars[at], h: d.bars[at + 1], l: d.bars[at + 2], c: d.bars[at + 3], v: d.bars[at + 4] });
  }
  if (full < d.slots && m > full * BAR) {
    // partial bar: rebuild from the path so far (the bar's real high/low may not have happened yet)
    const at = base + full * 5, f = (m - full * BAR) / BAR;
    const [o, h, l, c] = [d.bars[at], d.bars[at + 1], d.bars[at + 2], d.bars[at + 3]];
    const last = priceAt(d, i, m)!;
    const seen = [o, last, ...(f >= 1 / 3 ? [c >= o ? l : h] : []), ...(f >= 2 / 3 ? [c >= o ? h : l] : [])];
    out.push({ slot: full, o, h: Math.max(...seen), l: Math.min(...seen), c: last, v: Math.round(d.bars[at + 4] * f) });
  }
  return out;
}

/** Leverage 100 (x100) at a sim minute: yesterday's level x the average move of today's members. */
export function indexAt(d: DayData, minute: number) {
  let sum = 0, k = 0;
  for (let i = 0; i < d.n; i++) {
    if (!(d.flags[i] & 2) || !d.prevClose[i]) continue;
    sum += priceAt(d, i, minute)! / d.prevClose[i];
    k++;
  }
  return Math.round(d.indexPrev * (k ? sum / k : 1));
}

/** The live board: every trading stock's [last, prev close, high, low, volume] and Leverage 100, as of `minute`. */
export function board(d: DayData, minute: number) {
  const q: Record<number, [number, number, number, number, number]> = {};
  for (let i = 0; i < d.n; i++) {
    const s = sessionSoFar(d, i, minute);
    if (s) q[i + 1] = [s.last, d.prevClose[i] || s.open, s.high, s.low, s.volume];
  }
  return { index: { value: indexAt(d, minute), prev: d.indexPrev }, q };
}
