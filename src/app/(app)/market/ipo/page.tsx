import Link from "next/link";
import { requireMe } from "@/lib/auth";
import { Empty, SectionTitle, Tag, cx } from "@/components/ui";
import { ipoBoard, type IpoView } from "@/lib/market/ipo";
import { inr, pct, price, qty as fmtQty } from "@/lib/market/format";
import { IpoApply } from "./apply";

export const metadata = { title: "IPOs · Market" };

export default async function IpoPage() {
  const me = await requireMe();
  const { now, ipos, available } = await ipoBoard(me.id);
  const open = ipos.filter((i) => i.phase === "open");
  const upcoming = ipos.filter((i) => i.phase === "upcoming");
  const allotment = ipos.filter((i) => i.phase === "allotment");
  const listed = ipos.filter((i) => i.phase === "listed");
  const marketOpen = now.status === "open";

  return (
    <div className="flex flex-col gap-12">
      <div>
        <h1 className="text-2xl md:text-3xl">IPOs</h1>
        <p className="mt-1 max-w-2xl text-muted">
          New companies list here. Apply during the three subscription days; if more people apply than there are shares, a random draw gives one lot to each winner. Money for lots you don’t get comes back after the draw.
        </p>
      </div>

      {ipos.length === 0 && (
        <Empty title="No IPOs right now">A new listing shows up here about eight trading days before it starts trading.</Empty>
      )}

      {open.length > 0 && (
        <section aria-labelledby="open-h">
          <SectionTitle id="open-h">Open for applications</SectionTitle>
          <ul className="flex flex-col gap-4">
            {open.map((i) => (
              <li key={i.id} className="border border-orange/60 p-4 md:p-6">
                <Head ipo={i} />
                <Facts ipo={i} />
                <div className="mt-5 border-t border-line pt-5">
                  <IpoApply id={i.id} code={i.code} lot={i.lot} issue={i.issue_price} maxLots={i.max_lots} available={available}
                    applied={i.mine?.status === "applied" ? i.mine.lots : null} marketOpen={marketOpen} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {allotment.length > 0 && (
        <section aria-labelledby="allot-h">
          <SectionTitle id="allot-h">Allotment done, listing soon</SectionTitle>
          <ul className="flex flex-col gap-4">
            {allotment.map((i) => (
              <li key={i.id} className="border border-line p-4 md:p-6">
                <Head ipo={i} />
                <Facts ipo={i} />
                <p className="mt-4 text-sm">{allotLine(i)}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {upcoming.length > 0 && (
        <section aria-labelledby="up-h">
          <SectionTitle id="up-h">Upcoming</SectionTitle>
          <ul className="flex flex-col gap-4">
            {upcoming.map((i) => (
              <li key={i.id} className="border border-line p-4 md:p-6">
                <Head ipo={i} />
                <Facts ipo={i} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {listed.length > 0 && (
        <section aria-labelledby="listed-h">
          <SectionTitle id="listed-h">Recently listed</SectionTitle>
          <table className="data-table">
            <thead><tr><th>Stock</th><th className="r">Issue price</th><th className="r">Listing price</th><th className="r">Listing gain</th><th className="hidden sm:table-cell">You</th></tr></thead>
            <tbody>
              {listed.map((i) => {
                const gain = i.listingOpen != null ? i.listingOpen / i.issue_price - 1 : null;
                return (
                  <tr key={i.id}>
                    <td><Link href={`/market/${i.code}`} className="font-display font-semibold hover:text-orange">{i.code}</Link><span className="block text-sm text-muted">Listed Day {i.listing_day}</span></td>
                    <td className="r num">₹{price(i.issue_price)}</td>
                    <td className="r num">{i.listingOpen != null ? `₹${price(i.listingOpen)}` : "—"}</td>
                    <td className={cx("r num", gain != null && gain < 0 && "text-red")}>{gain != null ? pct(gain) : "—"}</td>
                    <td className="hidden text-sm text-muted sm:table-cell">{i.mine ? allotLine(i) : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}

function allotLine(i: IpoView) {
  const m = i.mine;
  if (!m) return "You didn’t apply.";
  if (m.status === "not_allotted") return `Not allotted. Your ${inr(m.amount)} came back.`;
  const won = m.allotted_lots ?? 0;
  const shares = `${fmtQty(won * i.lot)} shares`;
  return m.status === "listed" ? `You got ${shares}.` : `Allotted ${won} lot${won === 1 ? "" : "s"}: ${shares} arrive on Day ${i.listing_day}.`;
}

function Head({ ipo }: { ipo: IpoView }) {
  const stage = ipo.phase === "open" ? `Bids close after Day ${ipo.close_day}` : ipo.phase === "upcoming" ? `Opens Day ${ipo.open_day}` : `Lists Day ${ipo.listing_day}`;
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <p className="flex items-center gap-2 font-display text-xl font-bold">{ipo.code} <Tag>{ipo.sector}</Tag></p>
        <p className="text-sm text-muted">{ipo.name}</p>
      </div>
      <Tag tone={ipo.phase === "open" ? "orange" : "default"}>{stage}</Tag>
    </div>
  );
}

function Facts({ ipo }: { ipo: IpoView }) {
  const gmpPct = ipo.gmp != null ? ipo.gmp / ipo.issue_price : null;
  const facts: [string, React.ReactNode][] = [
    ["Issue price", `₹${price(ipo.issue_price)}`],
    ["Lot", `${fmtQty(ipo.lot)} shares · ${inr(ipo.lot * ipo.issue_price)}`],
    ["GMP", ipo.gmp != null
      ? <span className={ipo.gmp < 0 ? "text-red" : undefined}>{ipo.gmp >= 0 ? "+" : "−"}₹{price(Math.abs(ipo.gmp))} <span className="text-sm">({pct(gmpPct!)})</span></span>
      : "—"],
    ["Retail subscription", ipo.subscription != null ? `${ipo.subscription.toFixed(2)}×` : "Opens soon"],
  ];
  return (
    <>
      <dl className="mt-4 grid grid-cols-2 gap-px border border-line bg-line md:grid-cols-4">
        {facts.map(([k, v]) => (
          <div key={k} className="bg-night p-3 md:p-4"><dt className="label">{k}</dt><dd className="num mt-1">{v}</dd></div>
        ))}
      </dl>
      <p className="mt-2 text-sm text-muted">
        Subscription Day {ipo.open_day} to Day {ipo.close_day} · draw after Day {ipo.close_day} · lists Day {ipo.listing_day}.
        {ipo.gmp != null && " GMP is the grey-market premium: what traders expect the listing gain to be. It’s a rumour, not a promise."}
      </p>
    </>
  );
}
