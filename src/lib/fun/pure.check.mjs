// Assert-based self-check for pure.ts. Run: node src/lib/fun/pure.check.mjs
import assert from "node:assert/strict";
import { istDate, mathsCorrect, mathsQuestions, rng, streak } from "./pure.ts";

// same seed, same sequence; different seed, different sequence
const a = rng("2026-12-05:maths"), b = rng("2026-12-05:maths"), c = rng("2026-12-06:maths");
const sa = [a(), a(), a()], sb = [b(), b(), b()], sc = [c(), c(), c()];
assert.deepEqual(sa, sb);
assert.notDeepEqual(sa, sc);
assert.ok(sa.every((x) => x >= 0 && x < 1));

// IST date flips at 18:30 UTC
assert.equal(istDate(Date.parse("2026-12-05T18:29:00Z")), "2026-12-05");
assert.equal(istDate(Date.parse("2026-12-05T18:31:00Z")), "2026-12-06");

// five questions, all different templates, stable for a seed
const qs = mathsQuestions(rng("x"));
assert.equal(qs.length, 5);
assert.equal(new Set(qs.map((q) => q.prompt.slice(0, 12))).size, 5);
assert.deepEqual(mathsQuestions(rng("x")), qs);
for (let i = 0; i < 200; i++) for (const q of mathsQuestions(rng(`s${i}`))) assert.ok(Number.isFinite(q.answer) && q.answer !== 0, q.prompt);

// answer checking: 1% or the question's tolerance, symbols ignored, blanks wrong
assert.equal(mathsCorrect({ answer: 20, tol: 0.1 }, "20"), true);
assert.equal(mathsCorrect({ answer: 20, tol: 0.1 }, "20.1"), true);
assert.equal(mathsCorrect({ answer: 20, tol: 0.1 }, "20.5"), false);
assert.equal(mathsCorrect({ answer: 12, tol: 0.5 }, "12.4%"), true);
assert.equal(mathsCorrect({ answer: 176234, tol: 0 }, "₹1,75,000"), true, "within 1%");
assert.equal(mathsCorrect({ answer: 176234, tol: 0 }, "170000"), false);
assert.equal(mathsCorrect({ answer: -15, tol: 0.1 }, "-15"), true);
assert.equal(mathsCorrect({ answer: 3, tol: 0.1 }, ""), false);
assert.equal(mathsCorrect({ answer: 3, tol: 0.1 }, "abc"), false);

// streaks
assert.equal(streak([], "2026-12-05"), 0);
assert.equal(streak(["2026-12-05", "2026-12-04", "2026-12-03"], "2026-12-05"), 3);
assert.equal(streak(["2026-12-04", "2026-12-03"], "2026-12-05"), 2, "today not played yet keeps the streak");
assert.equal(streak(["2026-12-03"], "2026-12-05"), 0, "a missed day breaks it");
assert.equal(streak(["2026-12-01", "2026-11-30"], "2026-12-01"), 2, "across a month end");

console.log("fun: all checks passed");
