import { requireMe } from "@/lib/auth";
import { getNow, loadDay } from "@/lib/market/data";
import { board } from "@/lib/market/prices";
import { clockMs } from "@/lib/market/clock";
import { MarketBar, MarketProvider } from "./live";

export default async function MarketLayout({ children }: LayoutProps<"/market">) {
  await requireMe();
  const { now } = await getNow();
  const d = now.day >= 1 ? await loadDay(now.day).catch(() => null) : null;
  return (
    <MarketProvider initial={{ now, left: now.nextChange && now.nextChange - clockMs(), ...(d ? board(d, now.minute) : { index: null, q: {} }) }}>
      <MarketBar />
      {children}
    </MarketProvider>
  );
}
