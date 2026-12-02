// Assert-based self-check for scoring.ts. Run: node "src/app/(app)/league/scoring.check.mjs"
import assert from "node:assert/strict";
import { isCorrect, scoreAnswers } from "./scoring.ts";

const single = { id: "s", kind: "single", correct: 1, tolerance: 0, points: 10 };
const multi = { id: "m", kind: "multi", correct: [0, 2, 3], tolerance: 0, points: 10 };
const num = { id: "n", kind: "numeric", correct: 2000, tolerance: 0.02, points: 30 };
const zero = { id: "z", kind: "numeric", correct: 0, tolerance: 0.5, points: 5 };
const text = { id: "t", kind: "text", correct: null, tolerance: 0, points: 30 };

assert.equal(isCorrect(single, 1), true);
assert.equal(isCorrect(single, 0), false);
assert.equal(isCorrect(single, null), false);
assert.equal(isCorrect(multi, [3, 0, 2]), true, "order does not matter");
assert.equal(isCorrect(multi, [0, 2]), false, "partial is wrong");
assert.equal(isCorrect(multi, [0, 2, 3, 3]), true, "duplicates ignored");
assert.equal(isCorrect(num, 2040), true, "within +2%");
assert.equal(isCorrect(num, 1960), true, "within −2%");
assert.equal(isCorrect(num, 2041), false, "outside 2%");
assert.equal(isCorrect(num, "abc"), false);
assert.equal(isCorrect(zero, 0.4), true, "zero target uses absolute band");
assert.equal(isCorrect(text, "anything"), null);

const r = scoreAnswers([single, multi, num, text], { s: 1, m: [0, 2], n: 2010, t: "essay" });
assert.equal(r.auto, 40);
assert.equal(r.manual, true);
assert.deepEqual(r.result, { s: true, m: false, n: true, t: null });
assert.deepEqual(scoreAnswers([single], {}), { auto: 0, manual: false, result: { s: false } });
console.log("scoring: all checks passed");
