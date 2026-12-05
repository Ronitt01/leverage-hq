import { requireMe } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/server";
import { getInstruments } from "@/lib/market/data";
import { foDesk } from "@/lib/market/fo-desk";
import { INDEX, INDEX_CODE, contractLabel, parseKey } from "@/lib/market/fo";
import { FoNav } from "../fo-nav";
import { FoBook, type FoFill } from "../book";

export const metadata = { title: "Your F&O positions · Market" };

export default async function FoPositionsPage() {
  const me = await requireMe();
  const [data, insts, { data: fills }] = await Promise.all([
    foDesk(me.id, 0, 0),
    getInstruments(),
    createAdminClient().from("market_fo_trades").select("id, contract, side, qty, lot, price, charges, day, minute, reason")
      .eq("user_id", me.id).order("id", { ascending: false }).limit(200),
  ]);
  const code = new Map(insts.map((i) => [i.id, i.code]));
  // one big order fills in chunks; show it as one line with its average price
  const trades: FoFill[] = [];
  for (const t of fills ?? []) {
    const c = parseKey(t.contract);
    if (!c) continue;
    const lots = t.qty / t.lot, px = Number(t.price), last = trades.at(-1);
    if (last && last.contract === t.contract && last.side === t.side && last.day === t.day && Math.floor(last.minute) === Math.floor(Number(t.minute)) && last.reason === t.reason) {
      last.price = (last.price * last.lots + px * lots) / (last.lots + lots);
      last.lots += lots;
      last.charges += Number(t.charges);
      continue;
    }
    trades.push({
      id: Number(t.id), contract: t.contract, side: t.side as "buy" | "sell", lots, price: px, charges: Number(t.charges),
      day: t.day, minute: Number(t.minute), reason: t.reason as string | null, kind: c.kind,
      label: contractLabel(c, c.u === INDEX ? INDEX_CODE : code.get(c.u) ?? `#${c.u}`),
    });
  }
  return (
    <div className="flex flex-col gap-8">
      <FoNav count={data.positions.length} />
      <FoBook now={data.now} positions={data.positions} ivs={data.ivs} margin={data.margin} available={data.available} trades={trades.slice(0, 15)} />
    </div>
  );
}
