// node src/lib/market/club.check.ts
import assert from "node:assert/strict";
// @ts-expect-error node runs the .ts file directly
import { crowdOf, fundExit, navOf, NAV_START, parseRules, record, runBot, scoreThesis, twoInARow, type Daily } from "./club.ts";

// crowd: delivery and intraday net out per member
const c = crowdOf([
  { user_id: "a", instrument_id: 1, qty: 10 }, { user_id: "a", instrument_id: 1, qty: -10 },
  { user_id: "b", instrument_id: 1, qty: 5 }, { user_id: "c", instrument_id: 1, qty: -3 }, { user_id: "c", instrument_id: 2, qty: 1 },
]);
assert.deepEqual(c.get(1), { members: 2, longs: 1, shorts: 1 });
assert.deepEqual(c.get(2), { members: 1, longs: 1, shorts: 0 });

// theses
const long = { side: "long" as const, entry: 100, stop: 90, target: 120 };
assert.deepEqual(scoreThesis(long, [{ h: 110, l: 95, c: 105 }, { h: 121, l: 100, c: 118 }], false), { status: "target", last: 120, r: 2 });
assert.deepEqual(scoreThesis(long, [{ h: 125, l: 89, c: 100 }], false), { status: "stop", last: 90, r: -1 }, "stop first when both are touched");
assert.deepEqual(scoreThesis(long, [{ h: 110, l: 95, c: 105 }], false), { status: "open", last: 105, r: 0.5 });
assert.deepEqual(scoreThesis(long, [{ h: 110, l: 95, c: 105 }], true), { status: "expired", last: 105, r: 0.5 });
assert.equal(scoreThesis(long, [], true).status, "open", "nothing played yet");
const short = { side: "short" as const, entry: 100, stop: 105, target: 90 };
assert.deepEqual(scoreThesis(short, [{ h: 104, l: 89, c: 92 }], false), { status: "target", last: 90, r: 2 });
assert.deepEqual(scoreThesis(short, [{ h: 106, l: 99, c: 100 }], false).status, "stop");
const rec = record([{ status: "target", last: 1, r: 2 }, { status: "stop", last: 1, r: -1 }, { status: "open", last: 1, r: 3 }]);
assert.deepEqual(rec, { settled: 2, right: 1, targets: 1, avgR: 0.5 });

// funds
assert.equal(navOf(1_000_000, 1_000_000, 0), NAV_START);
assert.equal(navOf(1_000_000, 1_200_000, 100_000), 11_000, "fees paid to the manager don't lift the fund");
assert.equal(navOf(1_000_000, -5, 0), 0);
assert.deepEqual(fundExit(100, 12_000, 1_000_000, 20), { value: 1_200_000, fee: 40_000, payout: 1_160_000 });
assert.deepEqual(fundExit(100, 9_000, 1_000_000, 20), { value: 900_000, fee: 0, payout: 900_000 }, "no fee on a loss");
const w = (week_start: string, user_id: string) => ({ week_start, user_id });
assert.equal(twoInARow([w("2026-11-30", "a"), w("2026-12-07", "a")], "a"), true);
assert.equal(twoInARow([w("2026-11-23", "a"), w("2026-12-07", "a")], "a"), false, "a week in between");
assert.equal(twoInARow([w("2026-11-30", "a"), w("2026-12-07", "b")], "a"), false);

// bot rules
assert.throws(() => parseRules({ universe: [], entry: { kind: "dip", pct: 3 }, stop: 5, target: 10, hold: 5, size: 20 }), /1 to 10 stocks/);
assert.throws(() => parseRules({ universe: [1], entry: { kind: "cross", fast: 20, slow: 10 }, stop: 5, target: 10, hold: 5, size: 20 }), /fewer days/);
assert.throws(() => parseRules({ universe: [1], entry: { kind: "eval", code: "x" }, stop: 5, target: 10, hold: 5, size: 20 }), /Pick when/);
const rules = parseRules({ universe: ["1", "1"], entry: { kind: "dip", pct: "5" }, stop: "5", target: "10", hold: "3", size: "50" });
assert.deepEqual(rules.universe, [1]);

// bot run: day 2 dips 6%, buys at day 3's open 95, target 104.5 hit on day 4
const bars: Daily[] = [
  { day: 1, o: 100, h: 101, l: 99, c: 100 },
  { day: 2, o: 99, h: 99, l: 93, c: 94 },
  { day: 3, o: 95, h: 97, l: 94, c: 96 },
  { day: 4, o: 98, h: 106, l: 97, c: 105 },
  { day: 5, o: 105, h: 106, l: 104, c: 105 },
];
const run = runBot(rules, new Map([[1, bars]]), 2, 5, 10_000, 0);
assert.equal(run.trades.length, 1);
assert.deepEqual(run.trades[0], { id: 1, in_day: 3, out_day: 4, qty: 52, entry: 95, exit: 105, pnl: 520, why: "target" });
assert.equal(run.worth, 10_520);
assert.equal(run.winRate, 1);
// no lookahead: run to day 2 only and nothing is bought yet
assert.equal(runBot(rules, new Map([[1, bars]]), 2, 2, 10_000, 0).trades.length, 0);
// a gap through the stop sells at the open
const gap = runBot(rules, new Map([[1, [...bars.slice(0, 3), { day: 4, o: 80, h: 82, l: 79, c: 81 }]]]), 2, 4, 10_000, 0);
assert.deepEqual([gap.trades[0].exit, gap.trades[0].why], [80, "stop"]);
assert.ok(Math.abs(gap.maxDrawdown - (1 - 9_220 / 10_052)) < 1e-9, "from the day-3 peak to the stop-out");

console.log("club checks passed");
