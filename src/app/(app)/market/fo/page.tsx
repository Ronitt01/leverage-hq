import { requireMe } from "@/lib/auth";
import { foDesk } from "@/lib/market/fo-desk";
import { FoDesk } from "./desk";
import { FoNav } from "./fo-nav";

export const metadata = { title: "Futures & options · Market" };

export default async function FoPage({ searchParams }: PageProps<"/market/fo">) {
  const me = await requireMe();
  const sp = await searchParams;
  const data = await foDesk(me.id, Number(sp.u ?? 0) || 0, Number(sp.e ?? 0) || 0);
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <FoNav count={data.positions.length} />
        <p className="max-w-2xl text-muted">
          Trade Leverage 100 and the bigger stocks in lots. Futures settle their gain or loss into your cash at every close. Options are priced live from the stock’s own price and recent swings. Anything still open at expiry settles at that day’s closing price. You can sell (short) futures and options; that blocks margin.
        </p>
      </div>
      <FoDesk key={`${data.sel.u}:${data.expiry}`} {...data} />
    </div>
  );
}
