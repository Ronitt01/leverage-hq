// Self-check for insider tips. Run: node src/lib/market/whisper.check.ts
import assert from "node:assert/strict";
// @ts-expect-error -- Node runs this file directly, which needs the explicit .ts extension
import { TIPSTERS, direction, resolvesOn, stamp, tipLine } from "./whisper.ts";

// true tips point the way the price goes, fake ones the other way, and a flat stock can't carry either
assert.equal(direction("true", 100, 110), true);
assert.equal(direction("true", 100, 90), false);
assert.equal(direction("fake", 100, 110), false);
assert.equal(direction("fake", 100, 90), true);
assert.equal(direction("true", 100, 100), null);

// posted during the day: today is day one; after the close it starts tomorrow
assert.equal(resolvesOn(10, true, 5), 14);
assert.equal(resolvesOn(10, false, 5), 15);

const t = { up: true, base_price: 10000, resolves: 14 };
assert.deepEqual(stamp(t, 13, 12000), { move: null, right: null }, "hidden until the last close is in");
assert.equal(stamp(t, 14, 12000).right, true);
assert.equal(stamp(t, 14, 9000).right, false);
assert.equal(stamp({ ...t, up: false }, 20, 9000).right, true);
assert.equal(stamp(t, 14, 10000).right, false, "no move is not a win");
assert.ok(Math.abs(stamp(t, 14, 11000).move! - 0.1) < 1e-9);

for (const p of TIPSTERS) for (let n = 0; n < 6; n++) for (const up of [true, false]) {
  const s = tipLine(p.key, up, "ABC", n);
  assert.ok(s.includes("ABC") && !s.includes("{C}"));
}
console.log("insider tip checks passed");
