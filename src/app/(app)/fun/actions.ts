"use server";
import { revalidatePath } from "next/cache";
import { requireMe } from "@/lib/auth";
import { HILO_PAIRS, MATHS_SECONDS, getPuzzle, savePlay, startPlay, type Metric } from "@/lib/fun/games";
import { istDate, mathsCorrect } from "@/lib/fun/pure";

type Result<T = object> = ({ error?: undefined } & T) | { error: string };
const fail = (e: unknown) => {
  if ((e as { digest?: string })?.digest?.startsWith("NEXT_REDIRECT")) throw e; // signed out: let the redirect through
  return { error: e instanceof Error ? e.message : "Something went wrong. Try again." };
};

export async function submitChart(picks: unknown): Promise<Result> {
  try {
    const me = await requireMe();
    const day = istDate();
    const p = await getPuzzle("chart", day);
    if (!p) return { error: "Today’s charts aren’t ready yet." };
    if (!Array.isArray(picks) || picks.length !== p.items.length || !picks.every((x) => x === "up" || x === "down")) return { error: "Call every chart up or down first." };
    await startPlay(me.id, day, "chart");
    // a chart that ended exactly flat counts either call as right
    const score = p.items.filter((it, i) => it.up === null || (picks[i] === "up") === it.up).length;
    await savePlay(me.id, day, "chart", { score, state: { picks }, finished: true });
    revalidatePath("/fun", "layout");
    return {};
  } catch (e) {
    return fail(e);
  }
}

export type HiloSide = { code: string; name: string; sector: string };
export type HiloAnswer = { correct: boolean; a: number; b: number; done: boolean; score: number; next: { metric: Metric; a: HiloSide; b: HiloSide } | null };

export async function answerHilo(step: unknown, choice: unknown): Promise<Result<HiloAnswer>> {
  try {
    const me = await requireMe();
    const day = istDate();
    const p = await getPuzzle("hilo", day);
    if (!p) return { error: "Today’s game isn’t ready yet." };
    if (!Number.isInteger(step) || (choice !== "a" && choice !== "b")) return { error: "Pick one of the two companies." };
    const play = await startPlay(me.id, day, "hilo", { step: 0, log: [] });
    const st = play.state as { step: number; log: string[] };
    if (play.finished_at) return { error: "You’ve already played today. Come back tomorrow." };
    if (st.step !== step) return { error: "This round was already answered. Reload the page." };
    const pair = p.pairs[st.step];
    const [mine, other] = choice === "a" ? [pair.a.v, pair.b.v] : [pair.b.v, pair.a.v];
    const correct = mine >= other;
    const next = st.step + 1;
    const done = !correct || next === HILO_PAIRS;
    const score = correct ? next : st.step;
    await savePlay(me.id, day, "hilo", { score, state: { step: next, log: [...st.log, choice] }, finished: done }, st.step);
    if (done) revalidatePath("/fun", "layout");
    const view = (s: typeof pair.a) => ({ code: s.code, name: s.name, sector: s.sector });
    return { correct, a: pair.a.v, b: pair.b.v, done, score, next: done ? null : { metric: p.pairs[next].metric, a: view(p.pairs[next].a), b: view(p.pairs[next].b) } };
  } catch (e) {
    return fail(e);
  }
}

export async function startMaths(): Promise<Result> {
  try {
    const me = await requireMe();
    const day = istDate();
    if (!(await getPuzzle("maths", day))) return { error: "Today’s questions aren’t ready yet." };
    await startPlay(me.id, day, "maths"); // the clock starts now, on the server
    revalidatePath("/fun/quick-maths");
    return {};
  } catch (e) {
    return fail(e);
  }
}

export async function submitMaths(answers: unknown): Promise<Result> {
  try {
    const me = await requireMe();
    const day = istDate();
    const p = await getPuzzle("maths", day);
    if (!p) return { error: "Today’s questions aren’t ready yet." };
    if (!Array.isArray(answers) || answers.length !== p.questions.length || !answers.every((a) => typeof a === "string" && a.length <= 24)) return { error: "Send one answer per question." };
    const play = await startPlay(me.id, day, "maths");
    // a little grace for the network; anything later than that scores nothing
    const late = Date.now() - Date.parse(play.started_at) > (MATHS_SECONDS + 10) * 1000;
    const score = late ? 0 : p.questions.filter((q, i) => mathsCorrect(q, answers[i])).length;
    await savePlay(me.id, day, "maths", { score, state: { answers, late }, finished: true });
    revalidatePath("/fun", "layout");
    return {};
  } catch (e) {
    return fail(e);
  }
}
