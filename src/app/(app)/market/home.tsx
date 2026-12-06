"use client";
import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Empty, SectionTitle, cx } from "@/components/ui";
import type { ChargeConfig, Product, Side } from "@/lib/market/charges";
import { pct, price, qty as fmtQty, signed } from "@/lib/market/format";
import { useLive, type Quote } from "./live";
import { OrderTicket, typing } from "./ticket";

type Inst = { id: number; code: string; name: string; sector: string; first_day: number };
export type Holding = { id: number; product: Product; qty: number; avg: number; stop: number | null; target: number | null };
type Desk = { available: number; fund: number; charges: ChargeConfig; leverage: number; adv: Record<number, number> };

const change = (q: Quote) => q[0] / q[1] - 1;
const PRODUCT: Record<Product, string> = { CNC: "Delivery", MIS: "Intraday", HOLD: "Takeover" };

/* ---------- trade from anywhere on the page: one slide-in ticket ---------- */

const TradeCtx = createContext<(id: number, side?: Side) => void>(() => {});
export const useTrade = () => useContext(TradeCtx);

export function TradeDesk({ instruments, holdings, desk, children }: { instruments: Inst[]; holdings: Holding[]; desk: Desk; children: ReactNode }) {
  const [pick, setPick] = useState<{ id: number; side: Side } | null>(null);
  const id = pick?.id ?? null;
  const ref = useRef<HTMLDialogElement>(null);
  const inst = instruments.find((i) => i.id === id);
  useEffect(() => { if (id != null && !ref.current?.open) ref.current?.showModal(); }, [id]);
  const held = (p: Product) => holdings.filter((h) => h.id === id && h.product === p).reduce((s, h) => s + h.qty, 0);
  const open = useCallback((id: number, side: Side = "buy") => setPick({ id, side }), []);
  // B or S over a stock row (hovered, or focused from the keyboard) opens its ticket on that side
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (ref.current?.open || typing(e) || (e.key !== "b" && e.key !== "s")) return;
      const row = (document.activeElement?.closest("[data-trade-id]") ?? document.querySelector("[data-trade-id]:hover")) as HTMLElement | null;
      if (!row) return;
      e.preventDefault();
      open(Number(row.dataset.tradeId), e.key === "b" ? "buy" : "sell");
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [open]);
  return (
    <TradeCtx.Provider value={open}>
      {children}
      <dialog ref={ref} onClose={() => setPick(null)} aria-labelledby={inst ? `ticket-h-${inst.id}` : undefined}
        onClick={(e) => { if (e.target === e.currentTarget) ref.current?.close(); }}
        className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-full max-w-md overflow-y-auto border-l border-line bg-night p-0 text-bone backdrop:bg-black/60 open:translate-x-0 starting:open:translate-x-full transition-transform duration-200 ease-out motion-reduce:transition-none">
        {inst && (
          <div className="flex flex-col gap-4 p-4 md:p-6">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="truncate text-sm text-muted">{inst.name} · {inst.sector}</p>
                <Link href={`/market/${inst.code}`} className="label mt-1 inline-block hover:text-bone">Open chart and orders →</Link>
              </div>
              <button type="button" onClick={() => ref.current?.close()} className="min-h-11 min-w-11 border border-line text-sm text-muted hover:text-bone" aria-label="Close the trade panel">Close</button>
            </div>
            <OrderTicket key={`${inst.id}:${pick!.side}`} id={inst.id} code={inst.code} available={desk.available} fund={desk.fund} initialSide={pick!.side} adv={desk.adv[inst.id]}
              held={{ CNC: held("CNC"), MIS: held("MIS"), HOLD: held("HOLD") }} charges={desk.charges} leverage={desk.leverage} />
          </div>
        )}
      </dialog>
    </TradeCtx.Provider>
  );
}

export function TradeButton({ id, code, className }: { id: number; code: string; className?: string }) {
  const open = useTrade();
  return (
    <button type="button" onClick={() => open(id)} aria-label={`Trade ${code}`}
      className={cx("min-h-9 border border-line px-3 font-display text-xs font-semibold uppercase tracking-[0.08em] text-muted transition-colors duration-150 hover:border-orange hover:text-bone", className)}>
      Trade
    </button>
  );
}

/* ---------- breadth: how many stocks are up, down, flat ---------- */

export function Breadth({ instruments }: { instruments: Inst[] }) {
  const { live } = useLive();
  const [up, down, flat] = useMemo(() => {
    const c = [0, 0, 0];
    for (const i of instruments) { const q = live?.q[i.id]; if (q) c[q[0] > q[1] ? 0 : q[0] < q[1] ? 1 : 2]++; }
    return c;
  }, [instruments, live]);
  const n = up + down + flat;
  if (!n) return null;
  return (
    <div className="mt-4">
      <div className="flex h-1.5 w-full overflow-hidden bg-line" aria-hidden>
        <span className="bg-bone" style={{ width: `${(up / n) * 100}%` }} />
        <span className="bg-grey" style={{ width: `${(flat / n) * 100}%` }} />
        <span className="bg-red" style={{ width: `${(down / n) * 100}%` }} />
      </div>
      <p className="num mt-2 flex justify-between text-sm">
        <span>{up} rising</span><span className="text-muted">{flat} flat</span><span className="text-red">{down} falling</span>
      </p>
    </div>
  );
}

/* ---------- your open positions, live ---------- */

export function Holdings({ instruments, holdings, fo }: { instruments: Inst[]; holdings: Holding[]; fo: number }) {
  const { live } = useLive();
  const code = (id: number) => instruments.find((i) => i.id === id)?.code ?? "";
  const rows = holdings.map((h) => {
    const last = live?.q[h.id]?.[0] ?? h.avg;
    return { ...h, last, pl: (last - h.avg) * h.qty };
  });
  const total = rows.reduce((s, r) => s + r.pl, 0);
  return (
    <section aria-labelledby="holdings-h">
      <SectionTitle id="holdings-h" action={<Link href="/market/portfolio" className="label hover:text-bone">Portfolio</Link>}>
        Your positions {rows.length > 0 && <span className={cx("num ml-3 text-base", total >= 0 ? "text-bone" : "text-red")}>{signed(total)}</span>}
      </SectionTitle>
      {!rows.length ? (
        <Empty title={fo ? "No stock positions" : "No open positions"}>Pick a stock below and press Trade. Your positions show here with live profit and loss.</Empty>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {rows.map((r) => (
            <li key={`${r.id}:${r.product}`} data-trade-id={r.id} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 py-3 sm:grid-cols-[minmax(0,1fr)_8rem_9rem_auto]">
              <span className="min-w-0">
                <Link href={`/market/${code(r.id)}`} className="font-display font-semibold hover:text-orange">{code(r.id)}</Link>
                <span className="ml-2 text-sm text-muted">{r.qty < 0 ? `Short ${fmtQty(-r.qty)}` : fmtQty(r.qty)} @ ₹{price(r.avg)} · {PRODUCT[r.product]}</span>
                {(r.stop || r.target) && (
                  <span className="label block text-[0.6875rem]">{[r.stop && `Stop ₹${price(r.stop)}`, r.target && `Target ₹${price(r.target)}`].filter(Boolean).join(" · ")}</span>
                )}
              </span>
              <span className="num text-right text-sm text-muted max-sm:hidden">₹{price(r.last)}</span>
              <span className={cx("num text-right", r.pl >= 0 ? "text-bone" : "text-red")}>{signed(r.pl)} <span className="text-sm">{pct((r.last / r.avg - 1) * Math.sign(r.qty))}</span></span>
              <TradeButton id={r.id} code={code(r.id)} className="max-sm:col-span-2 max-sm:justify-self-start" />
            </li>
          ))}
        </ul>
      )}
      {fo > 0 && <p className="mt-3 text-sm text-muted">You also hold {fo} F&amp;O position{fo > 1 ? "s" : ""}. <Link href="/market/fo/positions" className="text-bone underline underline-offset-4 hover:text-orange">See them with live P&amp;L</Link></p>}
    </section>
  );
}

/* ---------- movers ---------- */

const MOVERS = { up: "Top gainers", down: "Top losers", value: "Most traded", unusual: "Unusual volume" } as const;

export function Movers({ instruments, avgVol }: { instruments: Inst[]; avgVol: Record<number, number> }) {
  const { live } = useLive();
  const [tab, setTab] = useState<keyof typeof MOVERS>("up");
  const lists = useMemo(() => {
    const rows = instruments.flatMap((i) => { const q = live?.q[i.id]; return q ? [{ ...i, q, ch: change(q) }] : []; });
    const now = live?.now;
    // shortcut: assumes volume builds evenly through the day; real days trade more at the open and close
    const frac = now?.status === "open" ? Math.max(30, now.minute) / 375 : 1;
    const ratio = (id: number, v: number) => (avgVol[id] ? v / (avgVol[id] * frac) : 0);
    return {
      up: rows.filter((r) => r.ch > 0).sort((a, b) => b.ch - a.ch).slice(0, 5).map((r) => ({ ...r, note: pct(r.ch) })),
      down: rows.filter((r) => r.ch < 0).sort((a, b) => a.ch - b.ch).slice(0, 5).map((r) => ({ ...r, note: pct(r.ch) })),
      value: rows.sort((a, b) => b.q[0] * b.q[4] - a.q[0] * a.q[4]).slice(0, 5).map((r) => ({ ...r, note: `₹${crore(r.q[0] * r.q[4])}` })),
      unusual: rows.map((r) => ({ ...r, x: ratio(r.id, r.q[4]) })).filter((r) => r.x >= 1.5).sort((a, b) => b.x - a.x).slice(0, 5).map((r) => ({ ...r, note: `${r.x.toFixed(1)}× usual` })),
    };
  }, [instruments, live, avgVol]);

  return (
    <section aria-labelledby="movers-h">
      <SectionTitle id="movers-h">Movers</SectionTitle>
      <div className="mb-3 flex gap-1 overflow-x-auto xl:hidden" role="group" aria-label="Choose a list">
        {(Object.keys(MOVERS) as (keyof typeof MOVERS)[]).map((k) => (
          <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)}
            className={cx("min-h-9 shrink-0 border px-3 text-sm transition-colors duration-150", tab === k ? "border-orange text-bone" : "border-line text-muted hover:text-bone")}>{MOVERS[k]}</button>
        ))}
      </div>
      <div className="grid gap-x-8 xl:grid-cols-4">
        {(Object.keys(MOVERS) as (keyof typeof MOVERS)[]).map((k) => (
          <div key={k} className={cx(tab !== k && "hidden xl:block")}>
            <h3 className="label mb-2 max-xl:sr-only">{MOVERS[k]}</h3>
            {!lists[k].length ? (
              <p className="border-y border-line py-3 text-sm text-muted">{k === "unusual" ? "Nothing trading far above its usual volume yet." : k === "up" ? "Nothing is up today." : k === "down" ? "Nothing is down today." : "No trades yet."}</p>
            ) : (
              <ol className="divide-y divide-line border-y border-line">
                {lists[k].map((r) => (
                  <li key={r.id}>
                    <Link href={`/market/${r.code}`} className="group flex items-center justify-between gap-3 py-2.5">
                      <span className="min-w-0">
                        <span className="block font-display font-semibold group-hover:text-orange">{r.code}</span>
                        <span className="block truncate text-xs text-muted">₹{price(r.q[0])}</span>
                      </span>
                      <span className={cx("num shrink-0 text-right text-sm", k === "down" ? "text-red" : k === "up" ? "text-bone" : "text-muted")}>{r.note}</span>
                    </Link>
                  </li>
                ))}
              </ol>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

const crore = (paise: number) => {
  const r = paise / 100;
  return r >= 1e7 ? `${(r / 1e7).toFixed(1)} Cr` : r >= 1e5 ? `${(r / 1e5).toFixed(1)} L` : Math.round(r).toLocaleString("en-IN");
};

/* ---------- sector heatmap: area = money traded today, colour = change ---------- */

type Box = { x: number; y: number; w: number; h: number };
/** Splits a box between weighted items, halving by weight along the longer side. Good enough squares for ~100 tiles. */
export function treemap<T extends { weight: number }>(items: T[], box: Box): (T & Box)[] {
  if (!items.length) return [];
  if (items.length === 1) return [{ ...items[0], ...box }];
  const total = items.reduce((s, i) => s + i.weight, 0);
  let acc = items[0].weight, k = 1;
  while (k < items.length - 1 && acc + items[k].weight <= total / 2) acc += items[k++].weight;
  const f = acc / total;
  const [a, b]: [Box, Box] = box.w >= box.h
    ? [{ ...box, w: box.w * f }, { ...box, x: box.x + box.w * f, w: box.w * (1 - f) }]
    : [{ ...box, h: box.h * f }, { ...box, y: box.y + box.h * f, h: box.h * (1 - f) }];
  return [...treemap(items.slice(0, k), a), ...treemap(items.slice(k), b)];
}

const wide = () => window.matchMedia("(min-width: 768px)").matches;
const onResize = (cb: () => void) => { const m = window.matchMedia("(min-width: 768px)"); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); };

function tint(ch: number) {
  const t = Math.min(1, Math.abs(ch) / 0.04);
  return `color-mix(in oklab, ${ch >= 0 ? "var(--color-gold)" : "var(--color-red-fill)"} ${Math.round(8 + t * 42)}%, var(--color-night))`;
}

export function Heatmap({ instruments }: { instruments: Inst[] }) {
  const { live } = useLive();
  const [zoom, setZoom] = useState<string | null>(null);
  const isWide = useSyncExternalStore(onResize, wide, () => true);
  const W = isWide ? 240 : 100, H = 100; // layout units; the box is 12:5 on desktop, 1:1 on phones
  const HEAD = isWide ? 4.5 : 5;

  const sectors = useMemo(() => {
    const by = new Map<string, { id: number; code: string; ch: number; weight: number }[]>();
    for (const i of instruments) {
      const q = live?.q[i.id];
      if (!q || (zoom && i.sector !== zoom)) continue;
      const list = by.get(i.sector) ?? [];
      list.push({ id: i.id, code: i.code, ch: change(q), weight: q[0] * q[4] });
      by.set(i.sector, list);
    }
    const all = [...by.values()].flat();
    const floor = all.reduce((s, x) => s + x.weight, 0) * 0.002 || 1; // early in the day nothing has traded: keep every tile visible
    return [...by].map(([name, list]) => {
      const tiles = list.map((t) => ({ ...t, weight: Math.max(t.weight, floor) })).sort((a, b) => b.weight - a.weight);
      return { name, tiles, weight: tiles.reduce((s, t) => s + t.weight, 0) };
    }).sort((a, b) => b.weight - a.weight);
  }, [instruments, live, zoom]);

  if (!sectors.length) return <Empty title="No prices yet">The heatmap fills in once the market opens.</Empty>;
  const boxes = treemap(sectors, { x: 0, y: 0, w: W, h: H });
  const pctX = (v: number) => `${(v / W) * 100}%`, pctY = (v: number) => `${(v / H) * 100}%`;

  return (
    <section aria-labelledby="heat-h">
      <SectionTitle id="heat-h" action={zoom ? <button type="button" onClick={() => setZoom(null)} className="label min-h-9 hover:text-bone">← All sectors</button> : <span className="label max-sm:hidden">Size: money traded today · Tap a sector to zoom</span>}>
        {zoom ?? "The market today"}
      </SectionTitle>
      <div className={cx("relative w-full overflow-hidden border border-line bg-night", isWide ? "aspect-[12/5]" : "aspect-square")}>
        {boxes.map((s) => {
          const head = !zoom && s.h > HEAD * 2.5 && s.w > 14 ? HEAD : 0;
          const tiles = treemap(s.tiles, { x: s.x, y: s.y + head, w: s.w, h: s.h - head });
          return (
            <div key={s.name} role="group" aria-label={s.name}>
              {head > 0 && (
                <button type="button" onClick={() => setZoom(s.name)} title={`Zoom into ${s.name}`}
                  className="absolute truncate border-r border-b border-night bg-raise px-1.5 text-left font-display text-[0.625rem] font-semibold uppercase tracking-[0.08em] text-ember-text hover:text-bone"
                  style={{ left: pctX(s.x), top: pctY(s.y), width: pctX(s.w), height: pctY(head) }}>{s.name}</button>
              )}
              {tiles.map((t) => {
                // rough glyph widths in layout units (a unit is ~4.6 px wide on desktop, ~3.5 px on phones)
                const u = isWide ? 4.6 : 3.5, big = t.w > (t.code.length * 10.5 + 8) / u && t.h > 14, show = t.w > (t.code.length * 7.2 + 4) / u && t.h > 6;
                return (
                  <Link key={t.id} href={`/market/${t.code}`} aria-label={`${t.code}, ${t.ch >= 0 ? "up" : "down"} ${pct(Math.abs(t.ch))}`}
                    className="absolute flex flex-col items-center justify-center overflow-hidden border border-night text-center outline-offset-[-2px] transition-[filter] duration-150 hover:brightness-125"
                    style={{ left: pctX(t.x), top: pctY(t.y), width: pctX(t.w), height: pctY(t.h), background: tint(t.ch) }}>
                    {show && <span className={cx("font-display font-semibold leading-tight", big ? "text-base" : "text-[0.6875rem]")}>{t.code}</span>}
                    {show && t.h > 10 && <span className={cx("num leading-tight", big ? "text-sm" : "text-[0.625rem]", t.ch < 0 && "text-bone")}>{pct(t.ch, 1)}</span>}
                  </Link>
                );
              })}
            </div>
          );
        })}
      </div>
      {!zoom && (
        <ul className="mt-3 flex flex-wrap gap-1.5 md:hidden" aria-label="Zoom into a sector">
          {sectors.map((s) => (
            <li key={s.name}><button type="button" onClick={() => setZoom(s.name)} className="min-h-9 border border-line px-2.5 text-xs text-muted hover:text-bone">{s.name}</button></li>
          ))}
        </ul>
      )}
    </section>
  );
}

