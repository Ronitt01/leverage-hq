// Self-check for order maths and the trade journal. Run: node src/lib/market/orders.check.ts
import assert from "node:assert/strict";
// @ts-expect-error -- Node runs this file directly, which needs the explicit .ts extension
import { journal, misFill, opening, slip, trailed, triggered } from "./orders.ts";

// slippage grows with size, buys pay up, sells get less, unknown volume costs nothing
assert.equal(slip(10000, 10, "buy", undefined), 10000);
assert.equal(slip(10000, 1, "buy", 1_000_000), 10000, "a tiny order rounds to no impact");
assert.equal(slip(10000, 10_000, "buy", 1_000_000), 10020, "1% of a day's volume: about 0.2%");
assert.equal(slip(10000, 10_000, "sell", 1_000_000), 9980);
assert.equal(slip(10000, 5_000_000, "buy", 1_000_000), 10300, "capped at 3%");

// intraday: open short, add, cover part, flip long
let p = { qty: 0, avg: 0 };
let m = misFill(p, "sell", 100, 200);
assert.deepEqual([m.qty, m.avg, m.closed, m.pnl], [-100, 200, 0, 0]);
m = misFill({ qty: -100, avg: 200 }, "sell", 100, 210);
assert.deepEqual([m.qty, m.avg], [-200, 205]);
m = misFill({ qty: -200, avg: 205 }, "buy", 50, 195);
assert.deepEqual([m.qty, m.avg, m.closed, m.pnl], [-150, 205, 50, 500], "covering lower makes money on a short");
m = misFill({ qty: -150, avg: 205 }, "buy", 200, 215);
assert.deepEqual([m.qty, m.avg, m.closed, m.opened, m.pnl], [50, 215, 150, 50, -1500], "a flip closes the short and opens a long at the fill");
m = misFill({ qty: 100, avg: 200 }, "sell", 100, 190);
assert.deepEqual([m.qty, m.pnl], [0, -1000]);
p = m;

// triggers: sell stop below, buy stop (short cover) above, targets and limits at least as good
assert.ok(triggered("stop", "sell", 100, 100) && !triggered("stop", "sell", 100, 101));
assert.ok(triggered("stop", "buy", 100, 100) && !triggered("stop", "buy", 100, 99));
assert.ok(triggered("target", "sell", 100, 101) && triggered("target", "buy", 100, 99));
assert.ok(triggered("limit", "buy", 100, 99) && !triggered("limit", "buy", 100, 101));

// trailing stops only move towards the price
assert.equal(trailed("sell", 95, 110, 5), 105);
assert.equal(trailed("sell", 105, 100, 5), 105, "never loosens");
assert.equal(trailed("buy", 105, 90, 5), 95);
assert.equal(trailed("buy", 95, 99, 5), 95);

// what a fill opens
assert.equal(opening(0, "sell", 10), 10);
assert.equal(opening(4, "sell", 10), 6);
assert.equal(opening(-4, "buy", 3), 0);
assert.equal(opening(-4, "sell", 3), 3);

// journal: stored P&L wins, old fills replay average cost, IPO shares without a cost are left out
const f = (id: number, product: "CNC" | "MIS", side: "buy" | "sell", qty: number, px: number, pnl: number | null = null) =>
  ({ id, instrument_id: 1, product, side, qty, fill_price: px, charges: 10, day: 1, reason: null, pnl });
const j = journal([
  f(1, "CNC", "buy", 10, 100), f(2, "CNC", "sell", 4, 110), // old fill: replayed, +40
  f(3, "MIS", "sell", 5, 200), f(4, "MIS", "buy", 5, 190, 50), // short with stored P&L
  f(5, "CNC", "sell", 20, 120), // more than the replay holds, no stored P&L: skipped
  f(6, "CNC", "sell", 6, 90, -60),
]);
assert.deepEqual(j.trades.map((t) => t.pnl), [40, 50, -60]);
assert.equal(j.trades[1].short, true);
assert.equal(j.trades[1].entry, 200);
assert.equal(j.trades[0].entry, 100);
assert.equal(j.charges, 60);
assert.equal(j.wins, 2);
assert.equal(j.profitFactor, 1.5);
assert.equal(j.best!.pnl, 50);
assert.equal(j.worst!.pnl, -60);
assert.equal(journal([]).winRate, null);
console.log("order checks passed");
