import "server-only";
import { createAdminClient } from "@/lib/supabase/server";
import { getInstruments, getNow } from "@/lib/market/data";
import { istDate, rng } from "@/lib/fun/pure";
import { mutate } from "@/lib/market/engine";
import { dealResult, weekOf, winningBid } from "./games-pure";

// Weekly deal room: one unnamed company a week, rebased so its last close is 100. Members send one sealed bid (a price
// and how much of it is borrowed); after the week the highest bid wins and everyone sees how their bid would have done
// once the next HOLD replay days played out. Built once on the week's first visit and stored, like the Fun Floor.

export type Bar = { o: number; h: number; l: number; c: number };
export type Deal = {
  sector: string; bars: Bar[];
  stats: { ret: number; vol: number; value: number }; // 60-day return, yearly volatility, average ₹ traded a day
  outcome: { code: string; name: string; after: Bar[]; exit: number }; // never sent to the browser before the reveal
};
export type Bid = { user_id: string; price: number; debt: number; updated_at: string };

export const BARS = 60, HOLD = 20;
const BORROW = 500; // a young replay draws from its last this-many days, which members won't reach for months
const db = () => createAdminClient();
const r2 = (x: number) => Math.round(x * 100) / 100;

async function makeDeal(week: string, limit: number, total: number): Promise<Deal | null> {
  const rand = rng(`${week}:deal`);
  const need = BARS + HOLD;
  const [floor, top] = limit < need + 1 ? [Math.max(1, total - BORROW), total] : [1, limit];
  const insts = (await getInstruments()).filter((i) => Math.max(i.first_day, floor) + need <= top);
  for (let tries = 0; tries < 30 && insts.length; tries++) {
    const inst = insts[Math.floor(rand() * insts.length)];
    const lo = Math.max(inst.first_day, floor) + BARS - 1, hi = top - HOLD;
    const end = lo + Math.floor(rand() * (hi - lo + 1));
    const { data, error } = await db().from("market_daily").select("day, o, h, l, c, v").eq("instrument_id", inst.id)
      .gte("day", end - BARS + 1).lte("day", end + HOLD).order("day");
    if (error) throw new Error(error.message);
    if (data?.length !== need) continue; // gaps (suspensions): try another
    const base = Number(data[BARS - 1].c); // the day of the deal is 100
    const bars = data.map((d) => ({ o: r2((d.o / base) * 100), h: r2((d.h / base) * 100), l: r2((d.l / base) * 100), c: r2((d.c / base) * 100) }));
    const seen = data.slice(0, BARS);
    const rets = seen.slice(1).map((d, i) => Math.log(d.c / seen[i].c));
    const mean = rets.reduce((s, x) => s + x, 0) / rets.length;
    const vol = Math.sqrt(rets.reduce((s, x) => s + (x - mean) ** 2, 0) / (rets.length - 1) * 252);
    const value = seen.slice(-20).reduce((s, d) => s + (d.c / 100) * Number(d.v), 0) / 20;
    return {
      sector: inst.sector, bars: bars.slice(0, BARS),
      stats: { ret: seen[BARS - 1].c / seen[0].c - 1, vol, value },
      outcome: { code: inst.code, name: inst.name, after: bars.slice(BARS), exit: bars[need - 1].c },
    };
  }
  return null;
}

/** This week's deal, built on first visit. Null while the replay hasn't started. */
export async function currentDeal() {
  const week = weekOf(istDate());
  const got = await db().from("market_deals").select("deal").eq("week", week).maybeSingle();
  if (got.error) throw new Error(got.error.message);
  if (got.data) return { week, deal: got.data.deal as Deal };
  const { clock, now } = await getNow();
  if (now.status === "unstarted") return { week, deal: null };
  const deal = await makeDeal(week, now.completed, clock.total_days);
  if (!deal) return { week, deal: null };
  const ins = await db().from("market_deals").upsert({ week, deal }, { onConflict: "week", ignoreDuplicates: true });
  if (ins.error) throw new Error(ins.error.message);
  // two first visits at once: keep whichever row landed
  const again = await db().from("market_deals").select("deal").eq("week", week).single();
  if (again.error) throw new Error(again.error.message);
  return { week, deal: again.data.deal as Deal };
}

export async function bidsFor(week: string) {
  const { data, error } = await db().from("market_deal_bids").select("user_id, price, debt, updated_at").eq("week", week);
  if (error) throw new Error(error.message);
  return (data ?? []).map((b) => ({ ...b, price: Number(b.price) })) as Bid[];
}

/**
 * Pays out every finished week exactly once: the winner's profit or loss goes into their takeover fund. The ledger row
 * (tagged with the week) is the receipt, saved in the same commit as the fund; two visitors racing both load the same
 * account version, only one commit wins, and the loser's retry finds the receipt and pays nothing. `settled` only
 * saves the lookup next time.
 * shortcut: the result lands when the week closes, not 20 replay days later, and a winner who spent their fund since
 * bidding can go below zero; hold the equity at bid time if that gets abused.
 */
export async function settleDeals(before: string) {
  const { data, error } = await db().from("market_deals").select("week, deal").lt("week", before).eq("settled", false);
  if (error) throw new Error(error.message);
  for (const { week, deal: d } of data ?? []) {
    const deal = d as Deal;
    const win = winningBid(await bidsFor(week));
    if (win) {
      const { profit } = dealResult(win.price, win.debt, deal.outcome.exit);
      const tag = `Deal room, week of ${week}:`;
      try {
        await mutate(win.user_id, async (book, ctx) => {
          const paid = await db().from("market_ledger").select("id").eq("user_id", win.user_id).eq("kind", "deal").like("note", `${tag}%`).limit(1);
          if (paid.error) throw new Error(paid.error.message);
          if (paid.data.length) return;
          book.acc.fund += profit;
          book.ledger.push({ day: ctx.now.completed, kind: "deal", amount: profit, note: `${tag} bought ${deal.outcome.code} at ${win.price} with ${win.debt}% borrowed, sold after ${HOLD} days at ${deal.outcome.exit.toFixed(1)}` });
        });
      } catch (e) {
        // many members opening the page at once all try to pay the same winner; a loser just leaves it to the next visit
        console.error("settleDeals", week, e instanceof Error ? e.message : e);
        continue;
      }
    }
    await db().from("market_deals").update({ settled: true }).eq("week", week);
  }
}

/** Finished weeks, newest first, each with its winner and every bid's would-be result. Settles any unpaid week first. */
export async function pastDeals(before: string) {
  await settleDeals(before);
  const { data, error } = await db().from("market_deals").select("week, deal").lt("week", before).order("week", { ascending: false });
  if (error) throw new Error(error.message);
  const { data: bids, error: e2 } = await db().from("market_deal_bids").select("week, user_id, price, debt, updated_at").lt("week", before);
  if (e2) throw new Error(e2.message);
  return (data ?? []).map((w) => {
    const deal = w.deal as Deal;
    const all = (bids ?? []).filter((b) => b.week === w.week).map((b) => ({ ...b, price: Number(b.price) }))
      .map((b) => ({ ...b, ...dealResult(b.price, b.debt, deal.outcome.exit) }));
    return { week: w.week as string, deal, bids: all.sort((a, b) => b.price - a.price), winner: winningBid(all) };
  });
}
