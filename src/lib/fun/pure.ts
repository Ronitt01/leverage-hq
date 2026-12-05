// Pure helpers for the Fun Floor games, shared by the server and the self-check (pure.check.mjs).

export type Game = "chart" | "hilo" | "maths";
export const GAMES: Game[] = ["chart", "hilo", "maths"];

/** Today's date in India, YYYY-MM-DD: every member gets the same puzzle for the same date. */
export const istDate = (ms = Date.now()) => new Date(ms + 330 * 60_000).toISOString().slice(0, 10);

/** Deterministic 0..1 generator from a string seed (xmur3 hash into mulberry32). */
export function rng(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const pick = <T,>(rand: () => number, xs: readonly T[]) => xs[Math.floor(rand() * xs.length)];

// ---------------------------------------------------------------- Quick Maths
export type MathsQ = { prompt: string; answer: number; unit: string; tol: number };

const inr = (n: number) => n.toLocaleString("en-IN");
const TEMPLATES: ((r: () => number) => MathsQ)[] = [
  (r) => {
    const eps = pick(r, [12, 15, 18, 20, 24, 25, 30, 40]), pe = 8 + Math.floor(r() * 33);
    return { prompt: `A stock trades at ₹${inr(eps * pe)} with earnings per share of ₹${eps}. What is its P/E?`, answer: pe, unit: "×", tol: 0.1 };
  },
  (r) => {
    const rev = 100 * (2 + Math.floor(r() * 19)), m = 4 + Math.floor(r() * 27);
    return { prompt: `Revenue is ₹${inr(rev)} crore and net profit is ₹${inr((rev * m) / 100)} crore. What is the net margin?`, answer: m, unit: "%", tol: 0.1 };
  },
  (r) => {
    const a = pick(r, [200, 250, 400, 500, 800, 1000, 1250]), c = pick(r, [-30, -25, -20, -15, -12, -10, -8, -5, 5, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60]);
    return { prompt: `A share moves from ₹${inr(a)} to ₹${inr((a * (100 + c)) / 100)}. What is the percentage change?`, answer: c, unit: "%", tol: 0.1 };
  },
  (r) => {
    const p = pick(r, [200, 250, 400, 500, 800, 1000]), y = pick(r, [1, 1.5, 2, 2.5, 3, 4, 5, 6]);
    return { prompt: `A share costs ₹${inr(p)} and pays a dividend of ₹${(p * y) / 100} a year. What is the dividend yield?`, answer: y, unit: "%", tol: 0.1 };
  },
  (r) => {
    const rate = pick(r, [6, 8, 10, 12, 15]), n = 2 + Math.floor(r() * 9);
    return { prompt: `₹1,00,000 grows at ${rate}% a year, compounded yearly, for ${n} years. Roughly what is it worth (in ₹)?`, answer: Math.round(100000 * (1 + rate / 100) ** n), unit: "₹", tol: 0 };
  },
  (r) => {
    const s = pick(r, [100, 200, 500, 1000]), n = pick(r, [2, 3, 4, 5]), g = pick(r, [5, 8, 10, 12, 15, 20]);
    return { prompt: `Sales grow from ₹${inr(s)} crore to ₹${inr(Math.round(s * (1 + g / 100) ** n))} crore in ${n} years. What is the CAGR?`, answer: g, unit: "%", tol: 0.5 };
  },
  (r) => {
    const rate = pick(r, [6, 8, 9, 12, 18, 24]);
    return { prompt: `Using the rule of 72, how many years does money take to double at ${rate}% a year?`, answer: 72 / rate, unit: "years", tol: 0.1 };
  },
];

/** Five questions, each from a different template, in a seeded order. */
export function mathsQuestions(rand: () => number): MathsQ[] {
  const order = TEMPLATES.map((t, i) => [rand(), i] as const).sort((a, b) => a[0] - b[0]).slice(0, 5);
  return order.map(([, i]) => TEMPLATES[i](rand));
}

/** Within 1% of the answer counts, or within the question's own tolerance if that's wider. */
export function mathsCorrect(q: Pick<MathsQ, "answer" | "tol">, given: string) {
  const g = Number(given.replace(/[₹,%\s×]/g, ""));
  if (!given.trim() || !Number.isFinite(g)) return false;
  return Math.abs(g - q.answer) <= Math.max(Math.abs(q.answer) * 0.01, q.tol);
}

// ---------------------------------------------------------------- streaks
/** Days in a row (IST) with at least one finished game, counting back from today, or from yesterday if today isn't played yet. */
export const SAVER_EVERY = 7, SAVER_MAX = 2;

/**
 * Streak with savers: every 7 days played in a row earns a saver (hold up to 2), and a saver covers one missed day
 * so the streak survives it (the covered day doesn't add to the count). Today not played yet never breaks anything.
 */
export function streakInfo(days: Iterable<string>, today: string) {
  const set = new Set(days);
  const sorted = [...set].filter((d) => d <= today).sort();
  if (!sorted.length) return { n: 0, savers: 0 };
  const next = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  let n = 0, savers = 0;
  for (let d = sorted[0]; d <= today; d = next(d)) {
    if (set.has(d)) {
      n++;
      if (n % SAVER_EVERY === 0) savers = Math.min(SAVER_MAX, savers + 1);
    } else if (d !== today) {
      if (savers > 0 && n > 0) savers--;
      else n = 0;
    }
  }
  return { n, savers };
}
