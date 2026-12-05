"use client";
import { useActionState, type ReactNode } from "react";
import { Button, ButtonLink, Empty, SectionTitle, Tag, cx } from "@/components/ui";
import { INDEX, greeksOf, marginPerUnit, parseKey, payoff, priceOf, type Contract, type Kind } from "@/lib/market/fo";
import { inr, inrWhole, pct, price, qty as fmtQty } from "@/lib/market/format";
import { simTime, type MarketNow } from "@/lib/market/clock";
import type { FoPosView } from "@/lib/market/fo-desk";
import { exitFoAction } from "../actions";
import { useLive } from "../live";

export type FoFill = { id: number; contract: string; side: "buy" | "sell"; lots: number; price: number; charges: number; day: number; minute: number; reason: string | null; kind: Kind; label: string };
type Props = { now: MarketNow; positions: FoPosView[]; ivs: Record<number, number>; margin: number; available: number; trades: FoFill[] };

type Row = FoPosView & { c: Contract; spot: number | null; ltp: number; pnl: number; cost: number; delta: number; theta: number; marginUsed: number };

const daysLeft = (e: number, day: number) => {
  const n = e - day;
  return n <= 0 ? "Expires today" : `${n} day${n > 1 ? "s" : ""} left`;
};
/** How far a strike is from the price, from the holder's side: "In the money 2.1%". */
function moneyness(c: Contract, spot: number) {
  const d = spot / c.strike! - 1;
  if (Math.abs(d) < 0.0025) return "At the money";
  const itm = c.kind === "CE" ? d > 0 : d < 0;
  return `${itm ? "In" : "Out of"} the money ${Math.abs(d * 100).toFixed(1)}%`;
}
/** Whole rupees, and lakh / crore once it gets long: "+₹4.50 L". */
function short(paise: number, sign = true) {
  const r = Math.abs(paise) / 100, s = paise < 0 ? "−" : sign && paise > 0 ? "+" : "";
  if (r >= 1e7) return `${s}₹${(r / 1e7).toFixed(2)} Cr`;
  if (r >= 1e5) return `${s}₹${(r / 1e5).toFixed(2)} L`;
  return `${s}${inrWhole(Math.abs(paise))}`;
}
const tone = (n: number) => (n < 0 ? "text-red" : n > 0 ? "text-bone" : "text-muted");
const arrow = (n: number) => <span aria-hidden>{n < 0 ? "▼ " : n > 0 ? "▲ " : ""}</span>;

/** The F&O book: live P&L, risk and margin across every open future and option, grouped by what they're on. */
export function FoBook(p: Props) {
  const { live } = useLive();
  const now = live?.now ?? p.now;
  const open = now.status === "open";
  const spotOf = (u: number) => (u === INDEX ? live?.index?.value : live?.q[u]?.[0]) ?? null;
  const prevOf = (u: number) => (u === INDEX ? live?.index?.prev : live?.q[u]?.[1]) ?? null;

  const rows: Row[] = p.positions.map((x) => {
    const c = parseKey(x.contract)!;
    const spot = spotOf(c.u), iv = p.ivs[c.u] ?? 0.3;
    const ltp = spot ? priceOf(c, spot, now.day, now.minute, iv) : x.mark;
    const g = spot ? greeksOf(c, spot, now.day, now.minute, iv) : null;
    return {
      ...x, c, spot, ltp,
      pnl: Math.round((ltp - x.avg_price) * x.qty),
      cost: x.avg_price * Math.abs(x.qty),
      delta: g && spot ? g.delta * x.qty * spot : 0,
      theta: g ? g.theta * x.qty : 0,
      marginUsed: spot ? Math.ceil(marginPerUnit(c, x.qty, spot, ltp) * Math.abs(x.qty)) : 0,
    };
  }).sort((a, b) => a.c.expiry - b.c.expiry);

  const groups = [...new Set(rows.map((r) => r.u))].map((u) => ({ u, rows: rows.filter((r) => r.u === u) }));
  const sum = (f: (r: Row) => number) => rows.reduce((s, r) => s + f(r), 0);
  const total = sum((r) => r.pnl);
  const nearest = rows[0]?.c.expiry;

  if (!rows.length) {
    return (
      <>
        <Summary items={[["Open P&L", "–"], ["Margin blocked", inr(p.margin)], ["Available", inr(Math.max(0, p.available))]]} />
        <Empty title="No open futures or options." action={<ButtonLink href="/market/fo" small>Open the option chain</ButtonLink>}>
          Anything you buy or sell from the chain shows up here with its live P&amp;L, risk and expiry until you exit or it settles.
        </Empty>
        <Fills trades={p.trades} />
      </>
    );
  }

  return (
    <>
      <Summary items={[
        ["Open P&L", <span key="p" className={tone(total)}>{arrow(total)}{short(total)}</span>],
        ["Margin blocked", short(p.margin, false)],
        ["Available", short(Math.max(0, p.available), false)],
        ["Net delta", <span key="d" title="Rupees you gain or lose for a 1% rise in the underlyings">{short(sum((r) => r.delta) / 100)}<span className="block text-sm font-normal text-muted">for a 1% rise</span></span>],
        ["Time decay", <span key="t" className={tone(sum((r) => r.theta))}>{short(sum((r) => r.theta))}<span className="block text-sm font-normal text-muted">a trading day</span></span>],
        ["Next expiry", nearest != null ? <span key="e">Day {nearest}<span className="block text-sm font-normal text-muted">{daysLeft(nearest, now.day)}</span></span> : "–"],
      ]} />
      {!open && <p className="-mt-4 text-sm text-muted">The market is closed. Prices are from {now.day >= 1 ? `day ${now.day}, ${simTime(now.minute)}` : "the last close"}; you can exit when it opens.</p>}

      {groups.map((g) => <Group key={g.u} rows={g.rows} spot={spotOf(g.u)} prev={prevOf(g.u)} iv={p.ivs[g.u] ?? 0.3} now={now} open={open} />)}

      <Fills trades={p.trades} />
    </>
  );
}

function Summary({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="ledger-total grid grid-cols-2 border-t border-line sm:grid-cols-3 xl:grid-cols-6">
      {items.map(([k, v]) => (
        <div key={k} className="border-b border-line py-4 pr-4 sm:border-b-0">
          <dt className="label text-[0.6875rem]">{k}</dt>
          <dd className="num mt-1.5 text-lg font-bold md:text-xl">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Group({ rows, spot, prev, iv, now, open }: { rows: Row[]; spot: number | null; prev: number | null; iv: number; now: MarketNow; open: boolean }) {
  const code = rows[0].label.split(" ")[0];
  const pnl = rows.reduce((s, r) => s + r.pnl, 0);
  const id = `u-${rows[0].u}`;
  return (
    <section aria-labelledby={id}>
      <SectionTitle id={id} action={<span className={cx("num text-lg font-bold", tone(pnl))}>{arrow(pnl)}{short(pnl)}</span>}>
        {code}
        {spot != null && (
          <span className="num ml-3 text-base font-normal text-muted">
            {price(spot)}{prev ? <span className={cx("ml-2", spot < prev ? "text-red" : "")}>{pct(spot / prev - 1)}</span> : null}
          </span>
        )}
      </SectionTitle>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start">
        {spot != null ? <Payoff rows={rows} spot={spot} iv={iv} now={now} /> : <p className="text-sm text-muted">The payoff chart shows once there’s a live price.</p>}
        <ul className="border-t border-line">
          {rows.map((r) => <Position key={r.contract} r={r} day={now.day} open={open} />)}
        </ul>
      </div>
    </section>
  );
}

function Position({ r, day, open }: { r: Row; day: number; open: boolean }) {
  const long = r.qty > 0, option = r.c.kind !== "FUT";
  const lots = Math.abs(r.qty) / r.lot;
  const be = option ? r.c.strike! + (r.c.kind === "CE" ? r.avg_price : -r.avg_price) : null;
  const stats: [string, string][] = [
    ["Avg", price(r.avg_price)],
    ["Now", price(r.ltp)],
    ...(be != null ? [["Breakeven", price(be)] as [string, string]] : []),
    ["Delta, 1% rise", short(r.delta / 100)],
    ...(option ? [["Decay a day", short(r.theta)] as [string, string]] : []),
    ["Margin", r.marginUsed ? short(r.marginUsed, false) : "None"],
  ];
  return (
    <li className="border-b border-line py-4">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4">
        <div className="min-w-0">
          <p className="font-display text-lg font-bold">{r.label}</p>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
            <Tag tone={long ? "default" : "red"}>{long ? (option ? "Bought" : "Long") : (option ? "Sold" : "Short")}</Tag>
            <span className="num">{fmtQty(lots)} lot{lots === 1 ? "" : "s"} · {fmtQty(Math.abs(r.qty))} units</span>
            <span>· {daysLeft(r.c.expiry, day)}</span>
            {option && r.spot != null && <span>· {moneyness(r.c, r.spot)}</span>}
          </p>
        </div>
        <div className="text-right">
          <p className={cx("num text-xl font-bold", tone(r.pnl))}>{arrow(r.pnl)}{short(r.pnl)}</p>
          {option && r.cost > 0 && <p className={cx("num text-sm", tone(r.pnl))}>{pct(r.pnl / r.cost)} on premium</p>}
        </div>
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-x-4 gap-y-2 text-sm sm:grid-cols-6">
        {stats.map(([k, v]) => (
          <div key={k}><dt className="label text-[0.625rem]">{k}</dt><dd className="num">{v}</dd></div>
        ))}
      </dl>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <ExitFo contract={r.contract} label={r.label} open={open} />
        <ButtonLink href={`/market/fo?u=${r.u}${option ? `&e=${r.c.expiry}` : ""}`} small variant="ghost">Trade more</ButtonLink>
      </div>
    </li>
  );
}

/** What the group pays across prices: at the nearest expiry (solid) and if the price moved right now (dashed). */
function Payoff({ rows, spot, iv, now }: { rows: Row[]; spot: number; iv: number; now: MarketNow }) {
  const { xs, now: nowV, exp, expDay, breakevens } = payoff(rows.map((r) => ({ c: r.c, qty: r.qty, avg: r.avg_price })), spot, now.day, now.minute, iv, 81);
  const W = 480, H = 220, PAD = 8;
  const lo = Math.min(0, ...exp, ...nowV), hi = Math.max(0, ...exp, ...nowV);
  const span = hi - lo || 1;
  const x = (S: number) => ((S - xs[0]) / (xs[xs.length - 1] - xs[0])) * W;
  const y = (v: number) => PAD + ((hi - v) / span) * (H - PAD * 2);
  const line = (v: number[]) => v.map((p, i) => `${x(xs[i]).toFixed(1)},${y(p).toFixed(1)}`).join(" ");
  // profit above the zero line in bone, loss below in red, by clipping one area twice
  const area = `${x(xs[0])},${y(0)} ${line(exp)} ${x(xs[xs.length - 1])},${y(0)}`;
  const id = `clip-${rows[0].u}`;
  const best = Math.max(...exp), worst = Math.min(...exp);
  // still rising (or falling) at either edge of the chart: the extreme lies past this range
  const n = exp.length, past = (dir: 1 | -1) => (exp[n - 1] - exp[n - 2]) * dir > 1 || (exp[0] - exp[1]) * dir > 1;
  const summary = `At expiry on day ${expDay}: ${breakevens.length ? `breakeven at ${breakevens.map((b) => `₹${price(b)}`).join(" and ")}` : "no breakeven in this range"}; best ${past(1) ? "keeps growing past this range" : short(best)}, worst ${past(-1) ? "keeps falling past this range" : short(worst)}.`;
  return (
    <figure className="m-0">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-56 w-full" role="img" aria-label={summary}>
        <defs>
          <clipPath id={`${id}-up`}><rect x="0" y="0" width={W} height={y(0)} /></clipPath>
          <clipPath id={`${id}-dn`}><rect x="0" y={y(0)} width={W} height={H - y(0)} /></clipPath>
        </defs>
        <polygon points={area} fill="var(--color-bone)" opacity="0.08" clipPath={`url(#${id}-up)`} />
        <polygon points={area} fill="var(--color-red-fill)" opacity="0.18" clipPath={`url(#${id}-dn)`} />
        <line x1="0" y1={y(0)} x2={W} y2={y(0)} stroke="var(--color-line-strong)" />
        <polyline fill="none" stroke="var(--color-muted)" strokeWidth="1.2" strokeDasharray="3 4" points={line(nowV)} />
        <polyline fill="none" stroke="var(--color-orange)" strokeWidth="2" points={line(exp)} />
        <line x1={x(spot)} y1="0" x2={x(spot)} y2={H} stroke="var(--color-bone)" strokeDasharray="2 3" opacity="0.6" />
        {breakevens.map((b) => <circle key={b} cx={x(b)} cy={y(0)} r="3.5" fill="var(--color-orange)" />)}
      </svg>
      <figcaption className="mt-2 flex flex-col gap-1 text-sm">
        <span className="flex flex-wrap gap-x-4 text-muted">
          <span><span aria-hidden className="mr-1.5 inline-block h-0.5 w-4 bg-orange align-middle" />At expiry, day {expDay}</span>
          <span><span aria-hidden className="mr-1.5 inline-block w-4 border-t border-dashed border-muted align-middle" />If it moved now</span>
          <span><span aria-hidden className="mr-1.5 inline-block w-4 border-t border-dashed border-bone align-middle" />Price now</span>
        </span>
        <span className="num flex justify-between text-xs text-muted"><span>₹{price(xs[0])}</span><span>₹{price(xs[xs.length - 1])}</span></span>
        <span className="text-muted">{summary}</span>
      </figcaption>
    </figure>
  );
}

function Fills({ trades }: { trades: FoFill[] }) {
  return (
    <section aria-labelledby="fills-h">
      <SectionTitle id="fills-h">Recent F&amp;O trades</SectionTitle>
      {!trades.length ? <Empty title="No trades yet." plate={null}>Your buys, sells, exits and expiries land here.</Empty> : (
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead><tr>
              <th scope="col">When</th><th scope="col">Contract</th><th scope="col">Side</th>
              <th scope="col" className="r">Lots</th><th scope="col" className="r">Price</th><th scope="col" className="r hidden sm:table-cell">Charges</th>
            </tr></thead>
            <tbody>
              {trades.map((t) => (
                <tr key={t.id}>
                  <td className="num whitespace-nowrap text-muted">Day {t.day} · {simTime(t.minute)}</td>
                  <td>{t.label}{t.reason && <span className="block text-xs text-muted">{t.reason === "expiry" ? "Settled at expiry" : "Closed by liquidation"}</span>}</td>
                  <td className={t.side === "sell" ? "text-red" : ""}>{t.side === "buy" ? "Buy" : "Sell"}</td>
                  <td className="r num">{fmtQty(t.lots)}</td>
                  <td className="r num">{price(Math.round(t.price))}</td>
                  <td className="r num hidden sm:table-cell">{inr(t.charges)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function ExitFo({ contract, label, open }: { contract: string; label: string; open: boolean }) {
  const [state, action, pending] = useActionState(exitFoAction, null);
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="contract" value={contract} />
      <Button type="submit" small variant="secondary" disabled={!open || pending} aria-label={`Exit ${label}`}>{pending ? "Exiting…" : "Exit"}</Button>
      {state?.error && <span role="alert" className="text-xs text-red">{state.error}</span>}
    </form>
  );
}
