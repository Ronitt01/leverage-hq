// Self-check for chart drawing maths. Run: node "src/app/(app)/market/drawings.check.ts"
import assert from "node:assert/strict";
// @ts-expect-error -- Node runs this file directly, which needs the explicit .ts extension
import { fibLevels, parseDrawings, rayEnd } from "./drawings.ts";

// a move from 100 up to 200: 0 sits at the top (end), 1 back at the start, 0.5 halfway
const f = fibLevels(100, 200);
assert.equal(f[0].p, 200);
assert.equal(f.at(-1)!.p, 100);
assert.equal(f.find((x) => x.r === 0.5)!.p, 150);
assert.ok(Math.abs(f.find((x) => x.r === 0.618)!.p - 138.2) < 1e-9);

// rays run on to the edge in the direction of the second point
assert.deepEqual(rayEnd(0, 0, 10, 10, 100), { x: 100, y: 100 });
assert.deepEqual(rayEnd(50, 0, 40, 10, 100), { x: 0, y: 50 });
assert.deepEqual(rayEnd(5, 5, 5, 9, 100), { x: 5, y: 9 }, "vertical ray stays put");

// the first version saved bare [a, b] trendlines
const a = { t: 1, p: 2 }, b = { t: 3, p: 4 };
assert.deepEqual(parseDrawings(JSON.stringify([[a, b]])), [{ kind: "trend", a, b }]);
assert.deepEqual(parseDrawings(JSON.stringify([{ kind: "rect", a, b }])), [{ kind: "rect", a, b }]);
assert.deepEqual(parseDrawings("not json"), []);
console.log("drawing checks passed");
