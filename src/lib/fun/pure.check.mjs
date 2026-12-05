// Assert-based self-check for pure.ts. Run: node src/lib/fun/pure.check.mjs
import assert from "node:assert/strict";
import { istDate, mathsCorrect, mathsQuestions, rng, streakInfo } from "./pure.ts";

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
assert.equal(streakInfo([], "2026-12-05").n, 0);
assert.equal(streakInfo(["2026-12-05", "2026-12-04", "2026-12-03"], "2026-12-05").n, 3);
assert.equal(streakInfo(["2026-12-04", "2026-12-03"], "2026-12-05").n, 2, "today not played yet keeps the streak");
assert.equal(streakInfo(["2026-12-03"], "2026-12-05").n, 0, "a missed day breaks it");
assert.equal(streakInfo(["2026-12-01", "2026-11-30"], "2026-12-01").n, 2, "across a month end");

// streak savers
const run = (from, count) => Array.from({ length: count }, (_, i) => new Date(Date.parse(`${from}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10));
assert.deepEqual(streakInfo([], "2026-12-05"), { n: 0, savers: 0 });
assert.deepEqual(streakInfo(run("2026-12-01", 5), "2026-12-05"), { n: 5, savers: 0 }, "agrees with streak() without savers");
assert.deepEqual(streakInfo(run("2026-12-01", 4), "2026-12-05"), { n: 4, savers: 0 }, "today not played yet");
assert.deepEqual(streakInfo(run("2026-12-01", 7), "2026-12-07"), { n: 7, savers: 1 }, "7 in a row earns a saver");
assert.deepEqual(streakInfo(run("2026-12-01", 7).concat(run("2026-12-09", 2)), "2026-12-10"), { n: 9, savers: 0 }, "the saver covers Dec 8");
assert.deepEqual(streakInfo(run("2026-12-01", 7).concat(run("2026-12-10", 1)), "2026-12-10"), { n: 1, savers: 0 }, "two missed days: one saved, then broken");
assert.deepEqual(streakInfo(run("2026-11-01", 28), "2026-11-28"), { n: 28, savers: 2 }, "savers cap at 2");
assert.deepEqual(streakInfo(["2026-12-01", "2026-12-03"], "2026-12-03"), { n: 1, savers: 0 }, "no saver yet: a gap breaks it");

console.log("fun: all checks passed");
