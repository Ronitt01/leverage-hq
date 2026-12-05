// Assert-based self-check for games-pure.ts. Run: node src/lib/market/games-pure.check.mjs
import assert from "node:assert/strict";
import { DEAL_SIZE, dealEquity, dealResult, weekOf, windowPnl, winningBid } from "./games-pure.ts";

assert.equal(weekOf("2026-12-07"), "2026-12-07", "Monday is its own week");
assert.equal(weekOf("2026-12-13"), "2026-12-07", "Sunday belongs to the Monday before");
assert.equal(weekOf("2026-12-05"), "2026-11-30", "across a month end");

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} vs ${b}`);
close(dealResult(100, 0, 110).roe, 0.1);
assert.equal(dealResult(100, 0, 110).profit, DEAL_SIZE / 10);
close(dealResult(100, 75, 110).roe, (110 - 75.75 - 25) / 25); // leverage multiplies the gain
close(dealResult(120, 75, 110).roe, (110 - 90.9 - 30) / 30); // and overpaying hurts more
close(dealResult(100, 75, 50).roe, -1); // equity floored at zero
assert.equal(dealResult(100, 75, 50).profit, -DEAL_SIZE / 4);

assert.equal(dealEquity(100, 0), DEAL_SIZE);
assert.equal(dealEquity(120, 75), (DEAL_SIZE * 30) / 100);
assert.equal(dealEquity(100, 75), -dealResult(100, 75, 0).profit, "the most a winner can lose is what they put in");

assert.equal(winningBid([]), null);
assert.equal(winningBid([{ id: "a", price: 105, updated_at: "2026-12-07T10:00" }, { id: "b", price: 110, updated_at: "2026-12-08T10:00" }]).id, "b");
assert.equal(winningBid([{ id: "a", price: 110, updated_at: "2026-12-08T10:00" }, { id: "b", price: 110, updated_at: "2026-12-07T10:00" }]).id, "b", "tie: earliest");

// held 10 at 100 before the window, closes at 120: +200
assert.equal(windowPnl([{ day: 5, side: "buy", qty: 10, price: 90, charges: 0 }], 10, 10, 20, 100, 120), 200);
// bought 10 at 100 inside the window with ₹5 charges, sold 10 at 130 after it: valued at the end close of 120
assert.equal(windowPnl([{ day: 12, side: "buy", qty: 10, price: 100, charges: 5 }, { day: 25, side: "sell", qty: 10, price: 130, charges: 5 }], 0, 10, 20, 100, 120), 195);
// round trip inside the window: only the trade result counts
assert.equal(windowPnl([{ day: 12, side: "buy", qty: 4, price: 100, charges: 1 }, { day: 13, side: "sell", qty: 4, price: 110, charges: 1 }], 0, 10, 20, 999, 999), 38);
// sold the opening holding inside the window
assert.equal(windowPnl([{ day: 15, side: "sell", qty: 10, price: 110, charges: 0 }], 0, 10, 20, 100, 120), 100);

console.log("market games: all checks passed");
