// Self-check for the trading rules. Run: node "src/app/(app)/trading/_lib/rules.check.ts"
import assert from "node:assert/strict";
// @ts-expect-error -- Node runs this file directly, which needs the explicit .ts extension
import { buyCost, checkAsset, checkBuyCash, checkQty, checkSell, checkThesis, SYMBOL_RE } from "./rules.ts";

const stock = { symbol: "AAPL", name: "Apple Inc. Common Stock", class: "us_equity", exchange: "NASDAQ", status: "active", tradable: true };
assert.equal(checkAsset(stock, []).ok, true);
assert.equal(checkAsset({ ...stock, exchange: "OTC" }, []).ok, false);
assert.equal(checkAsset({ ...stock, class: "crypto" }, []).ok, false);
assert.equal(checkAsset({ ...stock, tradable: false }, []).ok, false);
assert.equal(checkAsset(stock, ["aapl"]).ok, false);
assert.equal(checkAsset({ ...stock, symbol: "SPY", name: "SPDR S&P 500 ETF Trust", exchange: "ARCA" }, []).ok, false);
assert.equal(checkAsset({ ...stock, symbol: "QQQ", name: "Invesco QQQ Trust, Series 1" }, []).ok, false);

assert.equal(checkQty(1).ok, true);
assert.equal(checkQty(0).ok, false);
assert.equal(checkQty(1.5).ok, false);

assert.equal(buyCost(10, "limit", 100, null), 1000);
assert.equal(buyCost(10, "market", null, 100), 1020);
assert.equal(buyCost(10, "market", null, null), null);
assert.equal(checkBuyCash(1020, 1020).ok, true);
assert.equal(checkBuyCash(1020.01, 1020).ok, false);
assert.equal(checkBuyCash(null, 1e6).ok, false);

assert.equal(checkSell(5, 5).ok, true);
assert.equal(checkSell(6, 5).ok, false);
assert.equal(checkSell(1, 0).ok, false);

const t = { thesis: "x".repeat(40), catalyst: "earnings", horizon: "3 months", risk: "margins", invalidation: "guide cut" };
assert.equal(checkThesis(t).ok, true);
assert.equal(checkThesis({ ...t, thesis: "short" }).ok, false);
assert.equal(checkThesis({ ...t, risk: " " }).ok, false);

assert.ok(SYMBOL_RE.test("BRK.B") && SYMBOL_RE.test("F") && !SYMBOL_RE.test("aapl") && !SYMBOL_RE.test("TOOLONG"));
console.log("trading rules: all checks passed");
