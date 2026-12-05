// Self-check for the replay clock, the price path, the charges and futures/options pricing. Run: node src/lib/market/market.check.ts
// Optional: pass a built day file to check it decodes: node src/lib/market/market.check.ts C:/tmp/leverage-data/out/days/0001.bin.gz
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
// @ts-expect-error -- Node runs this file directly, which needs the explicit .ts extension
import { anchorForNextSlot, marketNow, simTime, slotOf } from "./clock.ts";
// @ts-expect-error -- see above
import { candlesSoFar, indexAt, parseDay, priceAt, sessionSoFar } from "./prices.ts";
// @ts-expect-error -- see above
import { equityCharges, foCharges, squareOffFee } from "./charges.ts";
// @ts-expect-error -- see above
import { blackScholes, futurePrice, ivFromCloses, keyOf, lotDay, lotSize, marginPerUnit, monthlyExpiries, optionExpiries, parseKey, payoff, priceOf, strikeStep, strikes, tradable, validStrike, yearsLeft } from "./fo.ts";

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
assert.deepEqual(equityCharges(cfg, "HOLD", "sell", 10_000_000), equityCharges(cfg, "CNC", "sell", 10_000_000), "takeover shares are charged like delivery");
assert.equal(equityCharges(cfg, "MIS", "buy", 10_000_000).stt, 0);
assert.equal(equityCharges(cfg, "MIS", "sell", 10_000_000).stt, 2500);
assert.equal(equityCharges(cfg, "CNC", "buy", 100_000).brokerage, 500); // ₹1,000 order: 0.1% is ₹1, minimum ₹5
assert.equal(squareOffFee(cfg), 5900);

// ---- futures and options
const fo = { brokerage_per_order: 20, stt_futures_sell_pct: 0.05, stt_options_sell_pct: 0.15, exchange_futures_pct: 0.00173, exchange_options_pct: 0.03503, stamp_futures_pct: 0.002, stamp_options_pct: 0.003, ipft_futures_pct: 0.0001, ipft_options_pct: 0.0005 };
const fc = foCharges({ ...cfg, fo }, true, "sell", 1_000_000); // ₹10,000 of premium sold
assert.equal(fc.brokerage, 2000);
assert.equal(fc.stt, 1500);
assert.equal(fc.stamp, 0);
assert.equal(foCharges({ ...cfg, fo }, false, "buy", 10_000_000).stamp, 200);
for (const k of ["FUT:0:2420", "CE:3:2420:145000", "PE:0:2405:7200000"]) assert.equal(keyOf(parseKey(k)!), k);
for (const bad of ["FUT:0:2420:100", "CE:3:2420", "XX:1:2", "CE:1:2:-5"]) assert.equal(parseKey(bad), null);
assert.deepEqual(monthlyExpiries(2401, 2905), [2420, 2440]);
assert.deepEqual(monthlyExpiries(2420, 2905), [2420, 2440]); // expiry day still trades
assert.deepEqual(monthlyExpiries(2890, 2905), [2900]);
assert.deepEqual(optionExpiries(0, 2401, 2905), [2405, 2410, 2420]);
assert.deepEqual(optionExpiries(0, 2416, 2905), [2420, 2425]);
assert.deepEqual(optionExpiries(5, 2401, 2905), [2420, 2440]);
assert.ok(tradable(parseKey("FUT:3:2440")!, 2401, 2905) && !tradable(parseKey("FUT:3:2460")!, 2401, 2905));
assert.equal(lotDay(2420), 2379);
assert.equal(lotSize(144_600), 100); // ₹1,446 stock: about ₹1.5 lakh a lot
assert.equal(lotSize(7_200_000), 2); // index at 72,000
assert.equal(strikeStep(144_600), 500); // ₹5 strikes
assert.equal(strikeStep(7_200_000), 25_000); // 250-point strikes
assert.equal(strikes(144_600).length, 21);
assert.ok(validStrike(145_000, 144_600) && !validStrike(145_100, 144_600) && !validStrike(200_000, 144_600));
assert.equal(yearsLeft(2420, 2420, 375), 0);
assert.equal(yearsLeft(2420, 2419, 375), 1 / 252);
assert.equal(futurePrice(100_000, 0), 100_000);
{ // put-call parity, Greeks signs, expiry payoff
  const S = 100_000, K = 102_000, T = 10 / 252, iv = 0.25;
  const c = blackScholes("CE", S, K, T, iv), p = blackScholes("PE", S, K, T, iv);
  assert.ok(Math.abs(c.price - p.price - (S - K * Math.exp(-0.065 * T))) < 1);
  assert.ok(c.delta > 0 && c.delta < 0.5 && p.delta < -0.5 && p.delta > -1);
  assert.ok(c.gamma > 0 && c.theta < 0 && c.vega > 0);
  assert.equal(blackScholes("CE", 105_000, K, 0, iv).price, 3_000);
  assert.equal(blackScholes("PE", 105_000, K, 0, iv).price, 0);
  assert.equal(priceOf(parseKey("CE:1:2420:102000")!, 105_000, 2420, 375, iv), 3_000); // settles at intrinsic
  assert.equal(priceOf(parseKey("CE:1:2420:150000")!, 100_000, 2400, 0, iv), 5); // never below one tick before expiry
}
assert.equal(ivFromCloses([100, 100, 100]), 0.3); // too little history
assert.equal(ivFromCloses(Array(21).fill(100)), 0.1); // flat prices hit the floor
assert.equal(marginPerUnit(parseKey("CE:1:2420:102000")!, 5, 100_000, 2_000), 0); // bought options: premium only
assert.ok(marginPerUnit(parseKey("CE:1:2420:102000")!, -5, 100_000, 2_000) > 2_000);
assert.equal(marginPerUnit(parseKey("FUT:0:2420")!, -2, 0, 7_200_000), 864_000);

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
{
  // payoff: a long ₹1,000 call bought at ₹20 breaks even at ₹1,020 at expiry and loses at most the premium
  const leg = { c: parseKey("CE:1:2420:100000")!, qty: 50, avg: 2_000 };
  const p = payoff([leg], 100_000, 2400, 0, 0.3);
  assert.equal(p.expDay, 2420);
  assert.equal(p.breakevens.length, 1);
  assert.ok(Math.abs(p.breakevens[0] - 102_000) < 300);
  assert.equal(Math.min(...p.exp), -2_000 * 50);
  assert.ok(p.now.every((v, i) => v >= p.exp[i] - 1)); // time value: worth at least intrinsic before expiry
  // a long future and a short future cancel everywhere
  const f = payoff([{ c: parseKey("FUT:1:2420")!, qty: 100, avg: 100_000 }, { c: parseKey("FUT:1:2420")!, qty: -100, avg: 100_000 }], 100_000, 2400, 0, 0.3);
  assert.ok(f.exp.every((v) => v === 0) && f.now.every((v) => v === 0));
}
console.log("market checks passed");
