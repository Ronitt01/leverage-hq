import Link from "next/link";
import { requireMe, isAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/server";
import { Notice, cx } from "@/components/ui";
import { avgVolume, getInstruments, loadDay } from "@/lib/market/data";
import { indexAt } from "@/lib/market/prices";
import { simTime } from "@/lib/market/clock";
import { fundAvailable, portfolio } from "@/lib/market/engine";
import { inr, pct, signed } from "@/lib/market/format";
import { StockBoard } from "./board";
import { Breadth, Heatmap, Holdings, Movers, TradeDesk, type Holding } from "./home";

export const metadata = { title: "Market" };

export default async function Market() {
  const me = await requireMe();
  const [{ book, ctx, netWorth, available }, instruments] = await Promise.all([portfolio(me.id), getInstruments()]);
  const { now } = ctx;
  // change today: against the last snapshot before the day on screen
  const base = now.status === "open" ? now.completed : now.completed - 1;
  const { data: snap } = await createAdminClient().from("market_snapshots").select("net_worth").eq("user_id", me.id).eq("day", base).maybeSingle();
  const change = snap ? netWorth - Number(snap.net_worth) : null;
  const line = now.day >= 1 ? await indexLine(now.day, now.status === "open" ? now.minute : 375) : null;
  const held = [...new Set([...book.positions.values()].map((p) => p.instrument_id))];
  const listed = instruments.filter((i) => i.first_day <= now.day); // future listings would give the timeline away
  const guard = (what: string) => (e: unknown) => { console.error(`market home: ${what} failed`, e); return null; }; // a side panel failing shouldn't take the page down
  const avgVol = await avgVolume(now.completed).catch(guard("volume"));
  const protect = (id: number, product: string, type: string) => book.open.find((o) => o.status === "open" && o.instrument_id === id && o.product === product && o.type === type)?.limit_price ?? null;
  const holdings: Holding[] = [...book.positions.values()].filter((p) => p.qty > 0).map((p) => ({
    id: p.instrument_id, product: p.product, qty: p.qty, avg: p.avg_price, stop: protect(p.instrument_id, p.product, "stop"), target: protect(p.instrument_id, p.product, "target"),
  }));

  return (
    <TradeDesk instruments={listed} holdings={holdings} desk={{ available, fund: fundAvailable(book, ctx), charges: ctx.charges, leverage: ctx.rules.mis_leverage }}>
    <div className="flex flex-col gap-12">
      {now.status === "unstarted" && (
        <Notice tone="info">The replay hasn’t started yet. {isAdmin(me) ? <>Start it from <Link href="/admin/market" className="underline">Admin → Market</Link>.</> : "You’ll see an announcement when it opens."}</Notice>
      )}
      {book.acc.liquidated_day != null && (
        <Notice tone="error">Your account was liquidated on Day {book.acc.liquidated_day} after losses wiped out your net worth. Ask an admin to reset it.</Notice>
      )}

      {/* focal block: your money, the one orange number on the floor */}
      <section aria-labelledby="me-h" className="grid items-end gap-8 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-7">
          <h2 id="me-h" className="label">Your net worth</h2>
          <p className="num mt-2.5 text-[2.75rem] leading-none font-bold break-all text-orange sm:text-6xl xl:text-[5rem]">{inr(netWorth)}</p>
          <p className="mt-2.5 text-sm text-muted">Net of borrowing. Only you see this.</p>
        </div>
        <div className="lg:col-span-5">
          {line && <IndexLine {...line} />}
          <Breadth instruments={listed} />
        </div>
      </section>

      <section aria-label="Account" className="ledger-total -mt-4 grid grid-cols-2 border-t border-line sm:grid-cols-3">
        <Stat label="Today" className="pr-6">
          {change == null ? "No trades yet" : <span className={change >= 0 ? "text-bone" : "text-red"}>{signed(change)} <span className="text-base">{pct(change / Math.max(1, Number(snap!.net_worth)))}</span></span>}
        </Stat>
        <Stat label="Dry powder" className="border-l border-line px-6">{inr(Math.max(0, available))}</Stat>
        <Stat label="Leverage used" className="col-span-2 border-t border-line sm:col-span-1 sm:border-t-0 sm:border-l sm:px-6">{book.acc.loan ? inr(book.acc.loan) : "None"}</Stat>
      </section>

      <Holdings instruments={listed} holdings={holdings} fo={book.fo.size} />
      <Heatmap instruments={listed} />
      <Movers instruments={listed} avgVol={avgVol ?? {}} />
      <StockBoard instruments={listed} held={held} />

      <p className="text-sm text-muted">
        Prices replay a real market from the past, with the names changed and the prices scaled. Four trading days play each day, from 09:00 to 21:00 IST.{" "}
        <Link href="/guide#market-h" className="underline underline-offset-4 hover:text-bone">How it works</Link>
      </p>
    </div>
    </TradeDesk>
  );
}

const Stat = ({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) => (
  <div className={cx("py-4.5", className)}>
    <p className="label">{label}</p>
    <div className="num mt-2 text-xl font-semibold md:text-[1.75rem]">{children}</div>
  </div>
);

/** Leverage 100 through the day so far, every 5 sim minutes, against yesterday’s close. */
async function indexLine(day: number, upTo: number) {
  const d = await loadDay(day).catch(() => null);
  if (!d) return null;
  const v: number[] = [];
  for (let m = 0; m <= upTo; m += 5) v.push(indexAt(d, m));
  return { v, prev: d.indexPrev, upTo };
}

function IndexLine({ v, prev, upTo }: { v: number[]; prev: number; upTo: number }) {
  const W = 480, H = 120, span = Math.max(...v.map((x) => Math.abs(x - prev)), prev * 0.002);
  const y = (x: number) => H / 2 - ((x - prev) / span) * (H / 2 - 6);
  const x = (i: number) => (i / Math.max(1, Math.ceil(375 / 5))) * W;
  const last = v[v.length - 1], up = last >= prev;
  return (
    <figure className="m-0">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-30 w-full" role="img" aria-label={`Leverage 100 today, ${up ? "up" : "down"} ${Math.abs((last / prev - 1) * 100).toFixed(2)}% at ${simTime(upTo)}`}>
        <line x1="0" y1={H / 2} x2={W} y2={H / 2} stroke="var(--color-line-strong)" strokeDasharray="2 4" />
        <polyline fill="none" stroke="var(--color-ember)" strokeWidth="1.6" points={v.map((p, i) => `${x(i).toFixed(1)},${y(p).toFixed(1)}`).join(" ")} />
        <circle cx={x(v.length - 1)} cy={y(last)} r="3" fill="var(--color-bone)" />
      </svg>
      <figcaption className="label flex justify-between text-[0.6875rem]"><span>09:15</span><span>Leverage 100 today</span><span>{simTime(upTo)}</span></figcaption>
    </figure>
  );
}
