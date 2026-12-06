import { requireMe } from "@/lib/auth";
import { getNow, loadDay } from "@/lib/market/data";
import { board } from "@/lib/market/prices";
import { clockMs } from "@/lib/market/clock";
import { MarketBar, MarketProvider } from "./live";
import { Tape } from "@/components/ui";
import { tapeItems } from "@/lib/market/tape";
import { after } from "next/server";
import { ensureFloorReport } from "@/lib/market/floor";

export default async function MarketLayout({ children }: LayoutProps<"/market">) {
  await requireMe();
  const { now } = await getNow();
  after(() => ensureFloorReport().catch((e) => console.error("floor report", e)));
  const [d, tape] = await Promise.all([now.day >= 1 ? loadDay(now.day).catch(() => null) : null, tapeItems()]);
  return (
    <MarketProvider initial={{ now, left: now.nextChange && now.nextChange - clockMs(), ...(d ? board(d, now.minute) : { index: null, q: {} }) }}>
      {tape.length > 0 && <div className="-mx-5 -mt-7 mb-9 md:-mx-10 md:-mt-10 lg:-mx-16"><Tape items={tape} /></div>}
      <MarketBar />
      {children}
    </MarketProvider>
  );
}
