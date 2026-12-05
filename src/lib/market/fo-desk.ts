import "server-only";
import { createAdminClient } from "@/lib/supabase/server";
import { loadDay } from "./data";
import { available, foPricer, mutate, prevOf, spotAt } from "./engine";
import { INDEX, INDEX_CODE, contractLabel, lotDay, lotSize, monthlyExpiries, optionExpiries, parseKey } from "./fo";

export type FoUnderlying = { u: number; code: string; name: string };
export type FoPosView = { contract: string; label: string; u: number; qty: number; lot: number; avg_price: number; mark: number };

/** Everything the F&O page needs: what can be traded, the chosen underlying's series, and the member's positions. */
export async function foDesk(userId: string, wantU: number, wantE: number) {
  const { book, ctx } = await mutate(userId);
  const { now, clock } = ctx;
  // after the close, show the series that trade on the next day
  const tradeDay = now.status === "open" ? now.day : now.day + 1;
  const total = clock.total_days;
  const near = monthlyExpiries(tradeDay, total)[0];

  const underlyings: FoUnderlying[] = [{ u: INDEX, code: INDEX_CODE, name: "Leverage 100 index" }];
  if (near && now.day >= 1) {
    const { data } = await createAdminClient().from("market_daily").select("instrument_id").eq("day", lotDay(near));
    const ok = new Set((data ?? []).map((r) => r.instrument_id));
    for (const i of [...ctx.inst.values()].sort((a, b) => a.code.localeCompare(b.code))) if (ok.has(i.id)) underlyings.push({ u: i.id, code: i.code, name: i.name });
  }
  const sel = underlyings.find((x) => x.u === wantU) ?? underlyings[0];
  const fut = monthlyExpiries(tradeDay, total);
  const opt = optionExpiries(sel.u, tradeDay, total);
  const expiry = opt.includes(wantE) ? wantE : opt[0] ?? null;

  const positions: FoPosView[] = [...book.fo.values()].map((p) => {
    const c = parseKey(p.contract)!;
    const code = c.u === INDEX ? INDEX_CODE : ctx.inst.get(c.u)?.code ?? `#${c.u}`;
    return { ...p, u: c.u, label: contractLabel(c, code) };
  });

  const us = [...new Set([sel.u, ...positions.map((p) => p.u)])];
  const pr = now.day >= 1 ? await foPricer(us, tradeDay - 45, now.completed) : null;
  const ivs = Object.fromEntries(us.map((u) => [u, pr?.iv(u, now.day) ?? 0.3]));
  const lots = Object.fromEntries([...new Set([...fut, ...opt])].map((e) => {
    const c = pr?.close(sel.u, lotDay(e));
    return [e, c ? lotSize(c) : null];
  }));
  const d = now.day >= 1 ? await loadDay(now.day) : null;

  return {
    now, total, tradeDay, underlyings, sel, fut, opt, expiry, lots, ivs, positions,
    // the strike grid comes from the close before the day being traded
    prev: d ? (now.status === "open" ? prevOf(d, sel.u) : spotAt(d, sel.u, now.minute)) : null,
    spot: d ? spotAt(d, sel.u, now.minute) : null,
    available: available(book, ctx),
    margin: book.foMargin,
    charges: ctx.charges,
  };
}
