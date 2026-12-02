// Pure scoring for Skill League quizzes. Self-check: node "src/app/(app)/league/scoring.check.mjs"

export type QuestionKind = "single" | "multi" | "numeric" | "text";
export type ScoredQuestion = { id: string; kind: QuestionKind; correct: unknown; tolerance: number; points: number };
export type Answer = number | number[] | string | null;

/** True/false for objective questions, null for text (scored by an admin against the rubric). */
export function isCorrect(q: ScoredQuestion, a: Answer): boolean | null {
  if (q.kind === "text") return null;
  if (a === null || a === undefined || a === "") return false;
  if (q.kind === "single") return typeof a === "number" && a === Number(q.correct);
  if (q.kind === "multi") {
    if (!Array.isArray(a) || !Array.isArray(q.correct)) return false;
    const want = [...(q.correct as number[])].map(Number).sort();
    const got = [...new Set(a)].sort();
    return want.length === got.length && want.every((v, i) => v === got[i]);
  }
  // numeric: within a relative tolerance (0.02 = ±2%); exact-zero answers use it as an absolute band
  const c = Number(q.correct);
  const n = typeof a === "number" ? a : Number(a);
  if (!Number.isFinite(n) || !Number.isFinite(c)) return false;
  const band = c === 0 ? q.tolerance : Math.abs(c) * q.tolerance;
  return Math.abs(n - c) <= band + 1e-9;
}

export function scoreAnswers(questions: ScoredQuestion[], answers: Record<string, Answer>) {
  let auto = 0;
  let manual = false;
  const result: Record<string, boolean | null> = {};
  for (const q of questions) {
    const ok = isCorrect(q, answers[q.id] ?? null);
    result[q.id] = ok;
    if (ok === null) manual = true;
    else if (ok) auto += q.points;
  }
  return { auto, manual, result };
}
