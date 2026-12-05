import "server-only";
import { createAdminClient } from "@/lib/supabase/server";
import { getInstruments, getNow } from "@/lib/market/data";
import { mathsQuestions, rng, type Game, type MathsQ } from "./pure";

// Daily puzzles are built from replay days that have already been played (the same limit members see in the
// market), built once on the first visit of the IST date and stored, so everyone gets the same one all day.

export type Bar = { o: number; h: number; l: number; c: number };
export type ChartPuzzle = { items: { bars: Bar[]; after: Bar[]; up: boolean | null; move: number }[] };
export type Side = { code: string; name: string; sector: string; v: number };
export type HiloPuzzle = { asOf: number; span?: number; pairs: { metric: "return" | "value"; a: Side; b: Side }[] };
export type MathsPuzzle = { questions: MathsQ[] };
type Puzzles = { chart: ChartPuzzle; hilo: HiloPuzzle; maths: MathsPuzzle };

export const CHART_BARS = 60, CHART_AHEAD = 5, HILO_PAIRS = 20, MATHS_SECONDS = 60;
const YEAR = 252; // trading days
const HILO_MIN_SPAN = 20; // a young replay compares returns over the history it has, from 20 days

/** The first replay day a market game can be played on (one after the last day its puzzle needs played). */
export const OPENS_ON = { chart: CHART_BARS + CHART_AHEAD + 2, hilo: HILO_MIN_SPAN + 2 } as const;

const db = () => createAdminClient();

/** Every row of a query, 1000 at a time. */
async function all<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const out: T[] = [];
  for (let off = 0; ; off += 1000) {
    const { data, error } = await page(off, off + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if ((data?.length ?? 0) < 1000) return out;
  }
}

const r2 = (x: number) => Math.round(x * 100) / 100;

async function makeChart(seed: string, limit: number): Promise<ChartPuzzle | null> {
  const rand = rng(seed);
  const insts = (await getInstruments()).filter((i) => Math.max(i.first_day, 1) + CHART_BARS + CHART_AHEAD <= limit);
  const items: ChartPuzzle["items"] = [];
  const used = new Set<number>();
  for (let tries = 0; items.length < 5 && tries < 60 && insts.length; tries++) {
    const inst = insts[Math.floor(rand() * insts.length)];
    if (used.has(inst.id)) continue;
    const lo = Math.max(inst.first_day, 1) + CHART_BARS - 1, hi = limit - CHART_AHEAD;
    const end = lo + Math.floor(rand() * (hi - lo + 1));
    const { data } = await db().from("market_daily").select("day, o, h, l, c").eq("instrument_id", inst.id)
      .gte("day", end - CHART_BARS + 1).lte("day", end + CHART_AHEAD).order("day");
    if (data?.length !== CHART_BARS + CHART_AHEAD) continue; // gaps (suspensions): try another
    // rebased so the first close is 100: shows the shape, hides which stock it is
    const base = Number(data[0].c);
    const bars = data.map((d) => ({ o: r2((d.o / base) * 100), h: r2((d.h / base) * 100), l: r2((d.l / base) * 100), c: r2((d.c / base) * 100) }));
    const from = Number(data[CHART_BARS - 1].c), to = Number(data[CHART_BARS + CHART_AHEAD - 1].c);
    items.push({ bars: bars.slice(0, CHART_BARS), after: bars.slice(CHART_BARS), up: to === from ? null : to > from, move: to / from - 1 });
    used.add(inst.id);
  }
  return items.length === 5 ? { items } : null;
}

async function makeHilo(seed: string, limit: number): Promise<HiloPuzzle | null> {
  const span = Math.min(YEAR, limit - 1);
  if (span < HILO_MIN_SPAN) return null;
  const rand = rng(seed);
  const insts = await getInstruments();
  const ends = await all<{ instrument_id: number; day: number; c: number }>((a, b) =>
    db().from("market_daily").select("instrument_id, day, c").in("day", [limit - span, limit]).order("instrument_id").order("day").range(a, b));
  const recent = await all<{ instrument_id: number; c: number; v: number }>((a, b) =>
    db().from("market_daily").select("instrument_id, c, v").gte("day", limit - 19).lte("day", limit).order("instrument_id").order("day").range(a, b));
  const ret = new Map<number, number>(), value = new Map<number, number>();
  for (const i of insts) {
    const start = ends.find((e) => e.instrument_id === i.id && e.day === limit - span), end = ends.find((e) => e.instrument_id === i.id && e.day === limit);
    if (start && end) ret.set(i.id, end.c / start.c - 1);
    const days = recent.filter((r) => r.instrument_id === i.id);
    // average rupees traded a day over the last 20 days (prices are paise)
    if (days.length >= 15) value.set(i.id, days.reduce((s, d) => s + (d.c / 100) * Number(d.v), 0) / days.length);
  }
  const side = (id: number, v: number): Side => {
    const i = insts.find((x) => x.id === id)!;
    return { code: i.code, name: i.name, sector: i.sector, v };
  };
  const pairs: HiloPuzzle["pairs"] = [];
  for (let tries = 0; pairs.length < HILO_PAIRS && tries < 500; tries++) {
    const metric = rand() < 0.5 ? "return" : "value";
    const pool = [...(metric === "return" ? ret : value)];
    if (pool.length < 2) break;
    const [x, y] = [pool[Math.floor(rand() * pool.length)], pool[Math.floor(rand() * pool.length)]];
    if (x[0] === y[0] || x[1] === y[1]) continue;
    pairs.push({ metric, a: side(x[0], x[1]), b: side(y[0], y[1]) });
  }
  return pairs.length === HILO_PAIRS ? { asOf: limit, span, pairs } : null;
}

/** Today's puzzle for a game, built and stored on first use; null while the market has too little history. */
export async function getPuzzle<G extends Game>(game: G, day: string): Promise<Puzzles[G] | null> {
  const read = async () => {
    const { data, error } = await db().from("game_days").select("puzzle").eq("day", day).eq("game", game).maybeSingle();
    if (error) throw new Error(`Fun Floor: could not read today’s puzzle (${error.message})`);
    return data?.puzzle as Puzzles[G] | undefined;
  };
  const have = await read();
  if (have) return have;
  const seed = `${day}:${game}`;
  let puzzle: Puzzles[Game] | null;
  if (game === "maths") puzzle = { questions: mathsQuestions(rng(seed)) };
  else {
    const { now } = await getNow();
    puzzle = game === "chart" ? await makeChart(seed, now.completed) : await makeHilo(seed, now.completed);
  }
  if (!puzzle) return null;
  // two first visitors at once: the insert that loses is ignored and both read the winner
  const { error } = await db().from("game_days").upsert({ day, game, puzzle }, { onConflict: "day,game", ignoreDuplicates: true });
  if (error) throw new Error(`Fun Floor: could not save today’s puzzle (${error.message})`);
  return (await read()) ?? null;
}

export type Play = { score: number; state: Record<string, unknown>; started_at: string; finished_at: string | null };

export async function getPlay(userId: string, day: string, game: Game): Promise<Play | null> {
  const { data, error } = await db().from("game_plays").select("score, state, started_at, finished_at").eq("user_id", userId).eq("day", day).eq("game", game).maybeSingle();
  if (error) throw new Error(`Fun Floor: could not read your game (${error.message})`);
  return data;
}

/** The member's play for today, created if it doesn't exist yet (a refresh can't restart a game). */
export async function startPlay(userId: string, day: string, game: Game, state: object = {}) {
  const { error } = await db().from("game_plays").upsert({ user_id: userId, day, game, state }, { onConflict: "user_id,day,game", ignoreDuplicates: true });
  if (error) throw new Error(`Fun Floor: could not start your game (${error.message})`);
  return (await getPlay(userId, day, game))!;
}

/** Writes the play only if it is still unfinished and (when given) still at the expected step, so a double submit can't count twice. */
export async function savePlay(userId: string, day: string, game: Game, patch: { score?: number; state: object; finished?: boolean }, step?: number) {
  let q = db().from("game_plays").update({ state: patch.state, ...(patch.score != null && { score: patch.score }), ...(patch.finished && { finished_at: new Date().toISOString() }) })
    .eq("user_id", userId).eq("day", day).eq("game", game).is("finished_at", null);
  if (step != null) q = q.eq("state->>step", String(step));
  const { data, error } = await q.select("user_id");
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error("This game was already played. Reload the page to see your result.");
}

/** Everyone's finished plays since a date, for leaderboards and streaks. */
export async function finishedSince(day: string) {
  return all<{ user_id: string; day: string; game: Game; score: number }>((a, b) =>
    db().from("game_plays").select("user_id, day, game, score").gte("day", day).not("finished_at", "is", null).order("day").range(a, b));
}
