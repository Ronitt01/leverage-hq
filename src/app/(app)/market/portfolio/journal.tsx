import { Empty, SectionTitle, cx } from "@/components/ui";
import { createAdminClient } from "@/lib/supabase/server";
import { all } from "@/lib/market/data";
import { inr, pct, price, qty as fmtQty, signed } from "@/lib/market/format";
import { journal, type JournalFill } from "@/lib/market/orders";

/** How you trade: closed trades, the numbers traders review themselves by, and each day's result.
 *  Counts from the last reset, if there was one. Takeover stakes are a separate game and stay out. */
export async function Journal({ userId, since, code }: { userId: string; since: number; code: (id: number) => string }) {
  const db = createAdminClient();
  const [fills, snaps] = await Promise.all([
    all<JournalFill>((a, b) => db.from("market_orders").select("id, instrument_id, product, side, qty, fill_price, charges, day, reason, pnl")
      .eq("user_id", userId).eq("status", "filled").neq("product", "HOLD").gt("day", since).order("id").range(a, b)),
    all<{ day: number; net_worth: number }>((a, b) => db.from("market_snapshots").select("day, net_worth").eq("user_id", userId).gte("day", since).order("day").range(a, b)),
  ]);
  const j = journal(fills.map((f) => ({ ...f, charges: Number(f.charges ?? 0), pnl: f.pnl == null ? null : Number(f.pnl) })));
  // each finished day's change in net worth (after loans), the last 60
  const days = snaps.slice(1).map((s, i) => ({ day: s.day, change: Number(s.net_worth) - Number(snaps[i].net_worth) })).slice(-60);
  const big = Math.max(1, ...days.map((d) => Math.abs(d.change)));
  const recent = j.trades.slice(-15).reverse();
  const net = j.gross - j.charges;

  return (
    <section aria-labelledby="journal-h">
      <SectionTitle id="journal-h">Trade journal</SectionTitle>
      {!j.trades.length ? (
        <Empty title="No closed trades yet">A trade lands here once you sell what you bought, or buy back what you sold short. Then you’ll see your win rate and where the money goes.</Empty>
      ) : (
        <div className="flex flex-col gap-8">
          <dl className="grid grid-cols-2 gap-px border border-line bg-line md:grid-cols-4">
            {([
              ["Realised profit", <span key="v" className={cx(j.gross < 0 && "text-red")}>{signed(Math.round(j.gross))}</span>, `${signed(Math.round(net))} after all charges`, true],
              ["Win rate", pct(j.winRate!, 0).replace("+", ""), `${j.wins} of ${j.trades.length} trades`, false],
              ["Average win / loss", <span key="v"><span className="whitespace-nowrap">{j.avgWin != null ? signed(Math.round(j.avgWin)) : "—"}</span> / <span className={cx("whitespace-nowrap", j.avgLoss != null && "text-red")}>{j.avgLoss != null ? inr(Math.round(j.avgLoss)) : "—"}</span></span>, "Keep losses smaller than wins", false],
              ["Profit factor", j.profitFactor != null ? j.profitFactor.toFixed(2) : "No losses yet", "₹ won per ₹ lost; above 1 is profitable", false],
              ["Charges paid", inr(Math.round(j.charges)), "Brokerage, taxes and fees", false],
              ["Best trade", j.best ? signed(Math.round(j.best.pnl)) : "—", j.best ? `${code(j.best.instrument_id)}, Day ${j.best.day}` : "", false],
              ["Worst trade", j.worst && j.worst.pnl < 0 ? <span key="v" className="text-red">{signed(Math.round(j.worst.pnl))}</span> : "—", j.worst && j.worst.pnl < 0 ? `${code(j.worst.instrument_id)}, Day ${j.worst.day}` : "No losing trades", false],
              ["Trades closed", fmtQty(j.trades.length), `${fmtQty(j.trades.filter((t) => t.short).length)} of them short`, false],
            ] as const).map(([k, v, note, focal]) => (
              <div key={k} className="bg-night p-4">
                <dt className={focal ? "label text-orange" : "label"}>{k}</dt>
                <dd className={cx("num mt-1", focal ? "text-2xl font-bold" : "text-lg")}>{v}</dd>
                {note && <dd className="mt-0.5 text-sm text-muted">{note}</dd>}
              </div>
            ))}
          </dl>

          {days.length > 1 && (
            <div>
              <h3 className="label mb-2">Day by day</h3>
              <ol className="flex flex-wrap gap-1" aria-label="Your net worth change on each trading day">
                {days.map((d) => (
                  <li key={d.day} title={`Day ${d.day}: ${signed(d.change)}`}
                    className={cx("size-4 border border-line",
                      d.change > 0 ? ["bg-gold/40", "bg-gold/70", "bg-gold"][Math.min(2, Math.floor((d.change / big) * 3))]
                      : d.change < 0 ? ["bg-red/40", "bg-red/70", "bg-red"][Math.min(2, Math.floor((-d.change / big) * 3))] : "bg-raise")}><span className="sr-only">Day {d.day}: {signed(d.change)}</span></li>
                ))}
              </ol>
              <p className="mt-2 text-sm text-muted">One square per trading day, oldest first: gold made money, red lost it, and deeper means more.</p>
            </div>
          )}

          <div>
            <h3 className="label mb-2">Latest closed trades</h3>
            <ul className="divide-y divide-line border-y border-line md:hidden">
              {recent.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-4 py-3 text-sm">
                  <span><strong className="font-display">{code(t.instrument_id)}</strong> <span className="text-muted">{t.short ? "short" : "long"} {fmtQty(t.qty)} · Day {t.day}</span>
                    <span className="block text-muted">₹{price(Math.round(t.entry))} → ₹{price(t.exit)}</span></span>
                  <span className={cx("num text-right", t.pnl >= 0 ? "text-bone" : "text-red")}>{signed(Math.round(t.pnl))}</span>
                </li>
              ))}
            </ul>
            <table className="data-table hidden md:table">
              <thead><tr><th>Day</th><th>Stock</th><th>Trade</th><th className="r">Shares</th><th className="r">In</th><th className="r">Out</th><th className="r">Profit / loss</th></tr></thead>
              <tbody>
                {recent.map((t) => (
                  <tr key={t.id}>
                    <td className="num text-sm text-muted">{t.day}</td>
                    <td className="font-display font-semibold">{code(t.instrument_id)}</td>
                    <td className="text-sm">{t.short ? "Short" : "Long"} · {t.product === "MIS" ? "intraday" : "delivery"}{t.reason === "square_off" ? " · auto square-off" : t.reason === "liquidation" ? " · liquidation" : ""}</td>
                    <td className="r num">{fmtQty(t.qty)}</td>
                    <td className="r num">{price(Math.round(t.entry))}</td>
                    <td className="r num">{price(t.exit)}</td>
                    <td className={cx("r num", t.pnl >= 0 ? "text-bone" : "text-red")}>{signed(Math.round(t.pnl))}<span className="block text-sm">{pct(((t.exit - t.entry) / t.entry) * (t.short ? -1 : 1))}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-sm text-muted">Profit is before charges. Trades closed before journals started (older sales of IPO or demerger shares) are left out.</p>
          </div>
        </div>
      )}
    </section>
  );
}
