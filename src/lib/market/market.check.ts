// Self-check for the replay clock, the price path and the charges. Run: node src/lib/market/market.check.ts
// Optional: pass a built day file to check it decodes: node src/lib/market/market.check.ts C:/tmp/leverage-data/out/days/0001.bin.gz
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
// @ts-expect-error -- Node runs this file directly, which needs the explicit .ts extension
import { anchorForNextSlot, marketNow, simTime, slotOf } from "./clock.ts";
// @ts-expect-error -- see above
import { candlesSoFar, indexAt, parseDay, priceAt, sessionSoFar } from "./prices.ts";
// @ts-expect-error -- see above
import { equityCharges, squareOffFee } from "./charges.ts";

// ---- clock: 2026-12-06 is anchor date, day 10 plays in the 09:00 slot
const at = (iso: string) => Date.parse(iso); // times written in IST below
const clock = { total_days: 100, anchor_date: "2026-12-06", anchor_day: 10, paused_day: null, paused_minute: null, start_day: null };
let n = marketNow(clock, at("2026-12-06T08:59:00+05:30"));
assert.deepEqual([n.status, n.day, n.completed], ["closed", 9, 9]);
n = marketNow(clock, at("2026-12-06T09:00:00+05:30"));
assert.deepEqual([n.status, n.day, n.minute, n.completed], ["open", 10, 0, 9]);
n = marketNow(clock, at("2026-12-06T10:30:00+05:30")); // halfway through the first slot
assert.deepEqual([n.status, n.day, n.minute], ["open", 10, 187.5]);
n = marketNow(clock, at("2026-12-06T20:59:59+05:30"));
assert.deepEqual([n.status, n.day], ["open", 13]);
n = marketNow(clock, at("2026-12-06T21:00:00+05:30"));
assert.deepEqual([n.status, n.day, n.completed], ["closed", 13, 13]);
n = marketNow(clock, at("2026-12-07T12:00:00+05:30"));
assert.deepEqual([n.status, n.day, n.minute], ["open", 15, 0]);
assert.equal(n.nextChange, at("2026-12-07T15:00:00+05:30"));
assert.equal(marketNow(clock, at("2026-12-06T08:00:00+05:30")).nextChange, at("2026-12-06T09:00:00+05:30"));
assert.equal(marketNow({ ...clock, anchor_day: 1 }, at("2026-12-05T22:00:00+05:30")).status, "pre"); // before day 1
// resuming (or starting past day 1) between slots must not replay the day before the run starts
n = marketNow({ ...clock, start_day: 11 }, at("2026-12-06T10:00:00+05:30"));
assert.deepEqual([n.status, n.day, n.completed, n.nextChange], ["closed", 10, 10, at("2026-12-06T12:00:00+05:30")]);
assert.equal(marketNow({ ...clock, start_day: 11 }, at("2026-12-06T12:00:00+05:30")).day, 11);
assert.equal(marketNow({ ...clock, total_days: 12 }, at("2026-12-06T18:30:00+05:30")).status, "ended");
assert.deepEqual(marketNow({ ...clock, paused_day: 11, paused_minute: 200 }, at("2026-12-06T13:00:00+05:30")), { status: "paused", day: 11, minute: 200, completed: 11, nextChange: null });
assert.equal(marketNow({ ...clock, anchor_date: null }).status, "unstarted");
assert.deepEqual(slotOf(clock, 15), { date: "2026-12-07", slot: 1, start: at("2026-12-07T12:00:00+05:30") });
assert.deepEqual(slotOf(clock, 9), { date: "2026-12-05", slot: 3, start: at("2026-12-05T18:00:00+05:30") });
// starting: the chosen day opens at the next slot boundary
assert.deepEqual(anchorForNextSlot(1, at("2026-12-06T10:10:00+05:30")), { anchor_date: "2026-12-06", anchor_day: 0, starts: at("2026-12-06T12:00:00+05:30") });
assert.deepEqual(anchorForNextSlot(1, at("2026-12-06T19:00:00+05:30")), { anchor_date: "2026-12-07", anchor_day: 1, starts: at("2026-12-07T09:00:00+05:30") });
assert.deepEqual(anchorForNextSlot(5, at("2026-12-06T07:00:00+05:30")), { anchor_date: "2026-12-06", anchor_day: 5, starts: at("2026-12-06T09:00:00+05:30") });
const a = anchorForNextSlot(1, at("2026-12-06T10:10:00+05:30"));
assert.equal(marketNow({ ...clock, ...a }, a.starts).day, 1);
assert.equal(simTime(0), "09:15");
assert.equal(simTime(365), "15:20");
assert.equal(simTime(375), "15:30");

// ---- price path: a tiny 2-stock, 3-slot day built by hand
function makeDay() {
  const n = 2, slots = 3, head = 16 + n * 5;
  const buf = new Uint8Array(head + n * slots * 20);
  const v = new DataView(buf.buffer);
  buf.set([76, 86, 48, 49]); // LV01
  v.setUint32(4, 7, true); v.setUint16(8, n, true); v.setUint16(10, slots, true); v.setUint32(12, 1_000_000, true);
  v.setInt32(16, 10000, true); v.setInt32(20, 0, true); // prev closes: stock 1 = ₹100, stock 2 not listed yet
  buf[16 + n * 4] = 3; buf[16 + n * 4 + 1] = 0; // stock 1 listed + in index
  const bars = [[10000, 10600, 9900, 10500, 10], [10500, 10500, 10200, 10300, 20], [10300, 10400, 10300, 10400, 30]];
  bars.forEach((b, s) => b.forEach((x, k) => v.setInt32(head + s * 20 + k * 4, x, true)));
  return buf;
}
const d = parseDay(makeDay());
assert.equal(priceAt(d, 0, 0), 10000); // open
assert.equal(priceAt(d, 0, 5 / 3), 9900); // up bar: low first...
assert.equal(priceAt(d, 0, 10 / 3), 10600); // ...then high
assert.equal(priceAt(d, 0, 5), 10500); // next bar opens
assert.equal(priceAt(d, 0, 999), 10400); // after the close
assert.equal(priceAt(d, 1, 3), null); // not listed
const so = sessionSoFar(d, 0, 2)!; // 2 minutes in: has seen 100 -> 99 -> rising towards 106
assert.equal(so.low, 9900);
assert.ok(so.high < 10600, "must not reveal the bar's high before it happens");
assert.equal(candlesSoFar(d, 0, 7).length, 2);
assert.equal(candlesSoFar(d, 0, 15).length, 3);
assert.equal(indexAt(d, 999), 1_040_000); // stock 1 up 4% -> index up 4%
assert.throws(() => parseDay(makeDay().slice(0, 50)));

// ---- charges (Groww rates as seeded)
const cfg = {
  gst_pct: 18,
  equity: { brokerage_pct: 0.1, brokerage_min: 5, brokerage_max: 20, stt_delivery_pct: 0.1, stt_intraday_sell_pct: 0.025, exchange_pct: 0.00307, sebi_pct: 0.0001, ipft_pct: 0.0001, stamp_delivery_pct: 0.015, stamp_intraday_pct: 0.003, dp_charge: 20, square_off_fee: 50 },
  fo: {},
};
const buy = equityCharges(cfg, "CNC", "buy", 10_000_000); // ₹1,00,000 delivery buy
assert.equal(buy.brokerage, 2000); // capped at ₹20
assert.equal(buy.stt, 10000); // ₹100
assert.equal(buy.stamp, 1500); // ₹15
assert.equal(buy.dp, 0);
assert.equal(buy.total, buy.brokerage + buy.stt + buy.exchange + buy.sebi + buy.ipft + buy.stamp + buy.gst);
assert.equal(equityCharges(cfg, "CNC", "sell", 10_000_000).dp, 2000);
assert.equal(equityCharges(cfg, "MIS", "buy", 10_000_000).stt, 0);
assert.equal(equityCharges(cfg, "MIS", "sell", 10_000_000).stt, 2500);
assert.equal(equityCharges(cfg, "CNC", "buy", 100_000).brokerage, 500); // ₹1,000 order: 0.1% is ₹1, minimum ₹5
assert.equal(squareOffFee(cfg), 5900);

// ---- a real day file, if given
if (process.argv[2]) {
  const day = parseDay(gunzipSync(readFileSync(process.argv[2])));
  let listedCount = 0;
  for (let i = 0; i < day.n; i++) {
    if (!(day.flags[i] & 1)) continue;
    listedCount++;
    for (let m = 0; m <= 375; m += 0.5) assert.ok(priceAt(day, i, m)! > 0);
  }
  console.log(`day ${day.day}: ${listedCount} stocks trading, Leverage 100 at close ${(indexAt(day, 375) / 100).toFixed(2)}`);
}
console.log("market checks passed");
