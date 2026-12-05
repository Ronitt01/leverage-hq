// Assert-based self-check for indicators.ts. Run: node src/lib/market/indicators.check.mjs
import assert from "node:assert/strict";
import { bollinger, ema, macd, rsi, sma, vwap } from "./indicators.ts";

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} vs ${b}`);

assert.deepEqual(sma([1, 2, 3, 4, 5], 3), [null, null, 2, 3, 4]);

// EMA(3): seed = avg(1,2,3) = 2, k = 0.5 → 4*0.5+2*0.5 = 3, then 5*0.5+3*0.5 = 4
assert.deepEqual(ema([1, 2, 3, 4, 5], 3), [null, null, 2, 3, 4]);

// Bollinger on a flat series: bands collapse onto the average
const flat = bollinger([5, 5, 5, 5], 3, 2);
assert.deepEqual(flat.upper, [null, null, 5, 5]);
assert.deepEqual(flat.lower, [null, null, 5, 5]);
// [1,2,3]: mean 2, population sd sqrt(2/3)
near(bollinger([1, 2, 3], 3, 2).upper[2], 2 + 2 * Math.sqrt(2 / 3), "upper band");

// RSI: only rises → 100; only falls → 0; equal ups and downs → 50
assert.equal(rsi([1, 2, 3, 4, 5], 3)[4], 100);
assert.equal(rsi([5, 4, 3, 2, 1], 3)[4], 0);
near(rsi([1, 2, 1, 2, 1, 2, 1], 2)[2], 50, "first RSI of equal moves");
assert.equal(rsi([1, 2, 3], 3)[2], null, "needs n changes first");

// MACD on a straight line: both EMAs lag by a constant, so the line is flat and the histogram reaches 0
const lin = Array.from({ length: 60 }, (_, i) => 100 + i);
const m = macd(lin);
assert.equal(m.line[24], null);
near(m.line[59], (26 - 12) / 2, "MACD of a unit slope");
near(m.hist[59], 0, "histogram of a flat MACD");
assert.equal(m.signal.findIndex((v) => v !== null), 25 + 8, "signal starts 8 bars after the MACD line");

// VWAP weights typical price by volume
const vw = vwap([{ h: 12, l: 8, c: 10, v: 1 }, { h: 22, l: 18, c: 20, v: 3 }]);
assert.deepEqual(vw, [10, 17.5]);

console.log("indicators: all checks passed");
