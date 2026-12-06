// Self-check for weekly league history. Run: node src/lib/weeks.check.ts
import assert from "node:assert/strict";
// @ts-expect-error -- Node runs this file directly, which needs the explicit .ts extension
import { history, rankBefore, weekStart, weekly } from "./weeks.ts";

// Monday 00:00 UTC starts a week; Sunday 23:59 still belongs to the week before
assert.equal(weekStart(Date.parse("2026-12-07T00:00:00Z")), Date.parse("2026-12-07T00:00:00Z"));
assert.equal(weekStart(Date.parse("2026-12-06T23:59:00Z")), Date.parse("2026-11-30T00:00:00Z"));
assert.equal(weekStart(Date.parse("2026-12-09T12:00:00Z")), Date.parse("2026-12-07T00:00:00Z"));

const rows = [
  // a: two attempts at call 1, the better one (last week) counts; 10 more this week
  { user_id: "a", challenge_id: "1", submitted_at: "2026-12-01T10:00:00Z", pts: 30 },
  { user_id: "a", challenge_id: "1", submitted_at: "2026-12-08T10:00:00Z", pts: 20 },
  { user_id: "a", challenge_id: "2", submitted_at: "2026-12-08T11:00:00Z", pts: 10 },
  // b: led last week, nothing this week
  { user_id: "b", challenge_id: "1", submitted_at: "2026-12-02T10:00:00Z", pts: 35 },
  // c: only this week, jumps to the top
  { user_id: "c", challenge_id: "2", submitted_at: "2026-12-09T10:00:00Z", pts: 50 },
];
const w = weekly(rows);
const last = Date.parse("2026-11-30T00:00:00Z"), cur = Date.parse("2026-12-07T00:00:00Z");
assert.equal(w.get("a")!.get(last), 30);
assert.equal(w.get("a")!.get(cur), 10);
assert.equal(rankBefore(w, "c", cur), null); // not on the board a week ago
assert.equal(rankBefore(w, "a", cur), 2);
assert.equal(rankBefore(w, "c"), 1);

const h = history(w, "a", Date.parse("2026-12-10T09:00:00Z"), 4);
assert.deepEqual(h.last.map((x) => x.pts), [0, 0, 30, 10]);
assert.equal(h.best, 30);
assert.equal(h.rank, 2); // c 50, a 40, b 35
assert.equal(h.rankLastWeek, 2); // b 35 > a 30
console.log("weeks checks passed");
