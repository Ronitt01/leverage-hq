"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useRef, useState } from "react";
import { Button, Empty, Field, Input, Notice, SectionTitle, Select, cx } from "@/components/ui";
import { foCharges, type ChargeConfig, type Side } from "@/lib/market/charges";
import { INDEX, contractLabel, greeksOf, keyOf, marginPerUnit, parseKey, priceOf, strikeStep, type Contract } from "@/lib/market/fo";
import { inr, price, qty as fmtQty, signed } from "@/lib/market/format";
import type { FoPosView, FoUnderlying } from "@/lib/market/fo-desk";
import type { MarketNow } from "@/lib/market/clock";
import { exitFoAction, placeFoAction } from "../actions";
import { useLive } from "../live";
import { Toggle } from "../ticket";

type Props = {
  now: MarketNow; tradeDay: number; underlyings: FoUnderlying[]; sel: FoUnderlying; fut: number[]; opt: number[]; expiry: number | null;
  lots: Record<number, number | null>; ivs: Record<number, number>; positions: FoPosView[];
  prev: number | null; spot: number | null; available: number; margin: number; charges: ChargeConfig;
};

const EACH = 8; // strikes either side of the money
const kindOf = (e: number) => (e % 20 === 0 ? "Monthly" : "Weekly");
const left = (e: number, day: number) => {
  const n = e - day;
  return n <= 0 ? "expires today" : `${n} day${n > 1 ? "s" : ""} left`;
};

/** Spot, day and minute from the live poll, falling back to what the server rendered. */
function useMoment(u: number, fallback: number | null, now: MarketNow) {
  const { live } = useLive();
  const n = live?.now ?? now;
  const spot = (u === INDEX ? live?.index?.value : live?.q[u]?.[0]) ?? fallback;
  const prev = n.status === "open" ? (u === INDEX ? live?.index?.prev : live?.q[u]?.[1]) : undefined;
  return { now: n, spot, livePrev: prev };
}

export function FoDesk(p: Props) {
  const router = useRouter();
  const { now, spot, livePrev } = useMoment(p.sel.u, p.spot, p.now);
  const [pick, setPick] = useState<{ key: string; side: Side } | null>(null);
  const open = now.status === "open";
  const iv = p.ivs[p.sel.u] ?? 0.3;
  const base = livePrev ?? p.prev;
  const step = base ? strikeStep(base) : 0;
  const atm = spot && step ? Math.round(spot / step) * step : 0;
  const grid = step ? Array.from({ length: EACH * 2 + 1 }, (_, i) => atm + (i - EACH) * step).filter((k) => k > 0) : [];
  const priceAt = (c: Contract) => (spot ? priceOf(c, spot, now.day, now.minute, iv) : null);
  const ticketRef = useRef<HTMLElement>(null);
  const choose = (c: Contract, side: Side = "buy") => {
    setPick({ key: keyOf(c), side });
    // below lg the ticket sits under the chain: bring it into view
    if (matchMedia("(max-width: 1023px)").matches) {
      const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
      requestAnimationFrame(() => ticketRef.current?.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" }));
    }
  };

  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-wrap items-end gap-x-8 gap-y-4">
        <div className="w-full sm:w-72">
          <Field label="Underlying" name="u">
            <Select name="u" value={p.sel.u} onChange={(e) => router.push(`/market/fo?u=${e.target.value}`)}>
              {p.underlyings.map((x) => <option key={x.u} value={x.u}>{x.code} · {x.name}</option>)}
            </Select>
          </Field>
        </div>
        <div>
          <p className="label">{p.sel.code}</p>
          <p className="num text-2xl font-bold">{spot ? price(spot) : "—"}</p>
        </div>
        <div>
          <p className="label">Volatility used</p>
          <p className="num text-lg">{(iv * 100).toFixed(1)}%</p>
        </div>
      </div>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <div className="flex min-w-0 flex-col gap-10">
          <section aria-labelledby="fut-h">
            <SectionTitle id="fut-h">Futures</SectionTitle>
            {p.fut.length === 0 ? <Empty title="No futures right now">The replay is close to its last day.</Empty> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="label text-left">
                    <th scope="col" className="py-2 pr-3 font-normal">Expiry</th>
                    <th scope="col" className="py-2 pr-3 text-right font-normal">Price</th>
                    <th scope="col" className="hidden py-2 pr-3 text-right font-normal sm:table-cell">Lot</th>
                    <th scope="col" className="py-2 pr-3 text-right font-normal">Margin / lot</th>
                    <th scope="col" className="py-2 text-right font-normal"><span className="sr-only">Trade</span></th>
                  </tr></thead>
                  <tbody>
                    {p.fut.map((e) => {
                      const c: Contract = { kind: "FUT", u: p.sel.u, expiry: e, strike: null };
                      const px = priceAt(c), lot = p.lots[e];
                      const on = pick?.key === keyOf(c);
                      return (
                        <tr key={e} className={cx("border-t border-line", on && "bg-raise")}>
                          <td className="py-2.5 pr-3">Day {e} <span className="text-muted">· {left(e, now.day)}</span></td>
                          <td className="num py-2.5 pr-3 text-right">{px ? price(px) : "—"}</td>
                          <td className="num hidden py-2.5 pr-3 text-right sm:table-cell">{lot ? fmtQty(lot) : "—"}</td>
                          <td className="num py-2.5 pr-3 text-right">{px && lot ? inr(Math.ceil(marginPerUnit(c, 1, spot!, px) * lot)) : "—"}</td>
                          <td className="py-2.5 text-right">
                            <span className="inline-flex gap-1">
                              <Button type="button" small variant="secondary" onClick={() => choose(c, "buy")} disabled={!lot}>Buy</Button>
                              <Button type="button" small variant="ghost" onClick={() => choose(c, "sell")} disabled={!lot}>Sell</Button>
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section aria-labelledby="chain-h">
            <SectionTitle id="chain-h">Option chain</SectionTitle>
            {p.opt.length > 0 && (
              <nav aria-label="Expiries" className="mb-4 flex flex-wrap gap-2">
                {p.opt.map((e) => (
                  <Link key={e} href={`/market/fo?u=${p.sel.u}&e=${e}`} aria-current={e === p.expiry ? "page" : undefined}
                    className={cx("border px-3 py-1.5 text-sm transition-colors duration-150", e === p.expiry ? "border-orange text-orange" : "border-line text-muted hover:text-bone")}>
                    Day {e} <span className="text-xs">· {kindOf(e)}</span>
                  </Link>
                ))}
              </nav>
            )}
            {p.expiry == null || !grid.length ? <Empty title="No options right now">Options show up here while the market has prices.</Empty> : (
              <Chain u={p.sel.u} expiry={p.expiry} grid={grid} spot={spot!} now={now} iv={iv} pick={pick?.key} choose={choose} lot={p.lots[p.expiry]} />
            )}
          </section>
        </div>

        <aside ref={ticketRef} className="scroll-mt-20 lg:sticky lg:top-6" aria-label="Order ticket">
          {pick ? (
            <FoTicket key={pick.key} k={pick.key} initialSide={pick.side} code={p.sel.code} lot={p.lots[parseKey(pick.key)!.expiry] ?? null}
              spot={spot} now={now} iv={iv} open={open} available={p.available} charges={p.charges} held={p.positions.find((x) => x.contract === pick.key)} />
          ) : (
            <div className="border border-dashed border-line p-5 text-sm text-muted">
              Pick a future, or a call or put price in the chain, to see its price, margin and Greeks here.
            </div>
          )}
        </aside>
      </div>

      <Positions positions={p.positions} ivs={p.ivs} margin={p.margin} available={p.available} open={open} />
    </div>
  );
}

function Chain({ u, expiry, grid, spot, now, iv, pick, choose, lot }: {
  u: number; expiry: number; grid: number[]; spot: number; now: MarketNow; iv: number; pick?: string; choose: (c: Contract) => void; lot: number | null;
}) {
  const row = (k: number) => {
    const ce: Contract = { kind: "CE", u, expiry, strike: k }, pe: Contract = { kind: "PE", u, expiry, strike: k };
    return { k, ce, pe, gc: greeksOf(ce, spot, now.day, now.minute, iv), gp: greeksOf(pe, spot, now.day, now.minute, iv), pc: priceOf(ce, spot, now.day, now.minute, iv), pp: priceOf(pe, spot, now.day, now.minute, iv) };
  };
  const cell = "num py-2 px-2 text-right";
  const greek = "hidden xl:table-cell";
  const PriceButton = ({ c, px }: { c: Contract; px: number }) => (
    <button type="button" onClick={() => choose(c)} aria-pressed={pick === keyOf(c)}
      aria-label={`${c.kind === "CE" ? "Call" : "Put"} ${price(c.strike!)} at ₹${price(px)}`}
      className={cx("num min-h-9 w-full px-2 text-right transition-colors duration-150 hover:text-orange", pick === keyOf(c) && "bg-orange text-ink hover:text-ink")}>
      {price(px)}
    </button>
  );
  return (
    <>
      <p className="mb-3 text-sm text-muted">
        Day {expiry} · {left(expiry, now.day)}{lot ? ` · lot ${fmtQty(lot)}` : ""}. Shaded rows are in the money. Tap a price to trade it.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">Calls on the left, puts on the right, strike in the middle</caption>
          <thead>
            <tr className="label">
              <th scope="colgroup" colSpan={2} className="py-1 text-left font-normal md:hidden">Calls</th>
              <th scope="colgroup" colSpan={6} className="hidden py-1 text-left font-normal md:table-cell">Calls</th>
              <th />
              <th scope="colgroup" colSpan={6} className="hidden py-1 text-right font-normal md:table-cell">Puts</th>
              <th scope="colgroup" colSpan={2} className="py-1 text-right font-normal md:hidden">Puts</th>
            </tr>
            <tr className="label border-b border-line">
              <th scope="col" className={cx(cell, greek, "font-normal")}>IV</th>
              <th scope="col" className={cx(cell, greek, "font-normal")}>Θ</th>
              <th scope="col" className={cx(cell, greek, "font-normal")}>Vega</th>
              <th scope="col" className={cx(cell, greek, "font-normal")}>Γ</th>
              <th scope="col" className={cx(cell, "font-normal")}>Δ</th>
              <th scope="col" className={cx(cell, "font-normal")}>Price</th>
              <th scope="col" className="px-2 py-2 text-center font-normal">Strike</th>
              <th scope="col" className={cx(cell, "font-normal")}>Price</th>
              <th scope="col" className={cx(cell, "font-normal")}>Δ</th>
              <th scope="col" className={cx(cell, greek, "font-normal")}>Γ</th>
              <th scope="col" className={cx(cell, greek, "font-normal")}>Vega</th>
              <th scope="col" className={cx(cell, greek, "font-normal")}>Θ</th>
              <th scope="col" className={cx(cell, greek, "font-normal")}>IV</th>
            </tr>
          </thead>
          <tbody>
            {grid.map(row).map(({ k, ce, pe, gc, gp, pc, pp }) => {
              const callItm = k < spot, putItm = k > spot;
              const c = cx("border-b border-line/60", callItm && "bg-raise"), q = cx("border-b border-line/60", putItm && "bg-raise");
              return (
                <tr key={k}>
                  <td className={cx(cell, greek, c, "text-muted")}>{(gc.iv * 100).toFixed(1)}</td>
                  <td className={cx(cell, greek, c, "text-muted")}>{price(gc.theta)}</td>
                  <td className={cx(cell, greek, c, "text-muted")}>{price(gc.vega)}</td>
                  <td className={cx(cell, greek, c, "text-muted")}>{gc.gamma.toFixed(4)}</td>
                  <td className={cx(cell, c, "text-muted")}>{gc.delta.toFixed(2)}</td>
                  <td className={cx("p-0", c)}><PriceButton c={ce} px={pc} /></td>
                  <th scope="row" className="num border-x border-line px-2 py-2 text-center font-semibold">{price(k)}</th>
                  <td className={cx("p-0", q)}><PriceButton c={pe} px={pp} /></td>
                  <td className={cx(cell, q, "text-muted")}>{gp.delta.toFixed(2)}</td>
                  <td className={cx(cell, greek, q, "text-muted")}>{gp.gamma.toFixed(4)}</td>
                  <td className={cx(cell, greek, q, "text-muted")}>{price(gp.vega)}</td>
                  <td className={cx(cell, greek, q, "text-muted")}>{price(gp.theta)}</td>
                  <td className={cx(cell, greek, q, "text-muted")}>{(gp.iv * 100).toFixed(1)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-muted">Δ delta per unit · Γ gamma per ₹1 move · Vega ₹ per 1 point of volatility · Θ ₹ lost per trading day · IV implied volatility %</p>
    </>
  );
}

function FoTicket({ k, initialSide, code, lot, spot, now, iv, open, available, charges, held }: {
  k: string; initialSide: Side; code: string; lot: number | null; spot: number | null; now: MarketNow; iv: number; open: boolean;
  available: number; charges: ChargeConfig; held?: FoPosView;
}) {
  const [state, action, pending] = useActionState(placeFoAction, null);
  const [side, setSide] = useState<Side>(initialSide);
  const [lots, setLots] = useState("1");
  const c = parseKey(k)!;
  const size = held?.lot ?? lot ?? 0;
  const n = Math.min(50, Math.max(0, Math.floor(Number(lots)) || 0));
  const units = n * size;
  const g = spot ? greeksOf(c, spot, now.day, now.minute, iv) : null;
  const px = spot ? priceOf(c, spot, now.day, now.minute, iv) : 0;
  const option = c.kind !== "FUT";
  const value = px * units;
  const ch = value ? foCharges(charges, option, side, value).total : 0;
  const q = side === "buy" ? units : -units;
  const margin = spot ? Math.ceil(marginPerUnit(c, q, spot, px) * units) : 0;
  const label = contractLabel(c, code);

  return (
    <form action={action} className="flex flex-col gap-4 border border-line p-4 md:p-5" aria-labelledby="fo-ticket-h">
      <div>
        <h2 id="fo-ticket-h" className="font-display text-lg">{label}</h2>
        <p className="num text-2xl font-bold">₹{price(px)}</p>
      </div>
      <input type="hidden" name="contract" value={k} />
      <Toggle legend="Action" name="side" value={side} onChange={setSide} options={[["buy", "Buy"], ["sell", "Sell"]]} />
      <Field label="Lots" name="lots" hint={size ? `${fmtQty(size)} units a lot · 1 to 50 lots` : undefined}>
        <Input name="lots" type="number" inputMode="numeric" min={1} max={50} step={1} required value={lots} onChange={(e) => setLots(e.target.value)} className="num" aria-describedby="lots-hint" />
      </Field>
      <dl className="grid grid-cols-2 gap-y-1 border-t border-line pt-3 text-sm">
        <dt className="text-muted">{option ? "Premium" : "Contract value"}</dt><dd className="num text-right">{inr(value)}</dd>
        <dt className="text-muted">Charges and taxes</dt><dd className="num text-right">{inr(ch)}</dd>
        {option && side === "buy" && <><dt className="text-bone">You pay</dt><dd className="num text-right text-bone">{inr(value + ch)}</dd></>}
        {option && side === "sell" && <><dt className="text-bone">You receive</dt><dd className="num text-right text-bone">{inr(Math.max(0, value - ch))}</dd></>}
        {margin > 0 && <><dt className="text-bone">Margin blocked</dt><dd className="num text-right text-bone">{inr(margin)}</dd></>}
        <dt className="text-muted">Available</dt><dd className={cx("num text-right", margin + (option && side === "buy" ? value : 0) > available ? "text-red" : "text-muted")}>{inr(Math.max(0, available))}</dd>
      </dl>
      {g && option && (
        <dl className="grid grid-cols-5 gap-2 border-t border-line pt-3 text-center text-sm">
          {[["Δ", g.delta.toFixed(2)], ["Γ", g.gamma.toFixed(4)], ["Θ", price(g.theta)], ["Vega", price(g.vega)], ["IV", `${(g.iv * 100).toFixed(1)}%`]].map(([t, v]) => (
            <div key={t}><dt className="label">{t}</dt><dd className="num">{v}</dd></div>
          ))}
        </dl>
      )}
      {held && <p className="text-sm text-muted">You hold {held.qty > 0 ? "" : "short "}{fmtQty(Math.abs(held.qty) / held.lot)} lot{Math.abs(held.qty) / held.lot === 1 ? "" : "s"} of this.</p>}
      {state?.error && <Notice tone="error">{state.error}</Notice>}
      {state?.ok && <Notice tone="success">{state.ok}</Notice>}
      <Button type="submit" variant={side === "sell" ? "danger" : "primary"} disabled={!open || pending || n < 1 || !size} aria-disabled={!open || pending}>
        {pending ? "Placing…" : !open ? "Market closed" : `${side === "buy" ? "Buy" : "Sell"} ${n || ""} lot${n === 1 ? "" : "s"}`}
      </Button>
    </form>
  );
}

function Positions({ positions, ivs, margin, available, open }: { positions: FoPosView[]; ivs: Record<number, number>; margin: number; available: number; open: boolean }) {
  const { live } = useLive();
  const now = live?.now;
  return (
    <section aria-labelledby="fo-pos-h">
      <SectionTitle id="fo-pos-h">Your F&amp;O positions</SectionTitle>
      <dl className="mb-4 flex flex-wrap gap-x-8 gap-y-2 text-sm">
        <div><dt className="label">Margin blocked</dt><dd className="num">{inr(margin)}</dd></div>
        <div><dt className="label">Available</dt><dd className="num">{inr(Math.max(0, available))}</dd></div>
      </dl>
      {positions.length === 0 ? <Empty title="No open positions">Futures and options you buy or sell show up here until you close them or they expire.</Empty> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="label text-left">
              <th scope="col" className="py-2 pr-3 font-normal">Contract</th>
              <th scope="col" className="py-2 pr-3 text-right font-normal">Lots</th>
              <th scope="col" className="hidden py-2 pr-3 text-right font-normal sm:table-cell">Avg</th>
              <th scope="col" className="py-2 pr-3 text-right font-normal">Now</th>
              <th scope="col" className="py-2 pr-3 text-right font-normal">P&amp;L</th>
              <th scope="col" className="py-2 font-normal"><span className="sr-only">Close</span></th>
            </tr></thead>
            <tbody>
              {positions.map((p) => {
                const c = parseKey(p.contract)!;
                const spot = c.u === INDEX ? live?.index?.value : live?.q[c.u]?.[0];
                const px = spot && now ? priceOf(c, spot, now.day, now.minute, ivs[c.u] ?? 0.3) : p.mark;
                const pnl = Math.round((px - p.avg_price) * p.qty);
                return (
                  <tr key={p.contract} className="border-t border-line">
                    <td className="py-2.5 pr-3">{p.label}</td>
                    <td className={cx("num py-2.5 pr-3 text-right", p.qty < 0 && "text-red")}>{p.qty < 0 ? "−" : ""}{fmtQty(Math.abs(p.qty) / p.lot)}</td>
                    <td className="num hidden py-2.5 pr-3 text-right sm:table-cell">{price(p.avg_price)}</td>
                    <td className="num py-2.5 pr-3 text-right">{price(px)}</td>
                    <td className={cx("num py-2.5 pr-3 text-right", pnl < 0 ? "text-red" : "text-bone")}><span aria-hidden>{pnl < 0 ? "▼ " : "▲ "}</span>{signed(pnl)}</td>
                    <td className="py-2.5 text-right"><ExitFo contract={p.contract} label={p.label} open={open} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function ExitFo({ contract, label, open }: { contract: string; label: string; open: boolean }) {
  const [state, action, pending] = useActionState(exitFoAction, null);
  return (
    <form action={action} className="flex flex-col items-end gap-1">
      <input type="hidden" name="contract" value={contract} />
      <Button type="submit" small variant="ghost" disabled={!open || pending} aria-label={`Close ${label}`}>{pending ? "Closing…" : "Exit"}</Button>
      {state?.error && <span role="alert" className="text-xs text-red">{state.error}</span>}
    </form>
  );
}
