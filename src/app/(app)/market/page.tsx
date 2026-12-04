import Link from "next/link";
import { requireMe, isAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/server";
import { Notice, cx } from "@/components/ui";
import { getInstruments } from "@/lib/market/data";
import { portfolio } from "@/lib/market/engine";
import { inr, pct, signed } from "@/lib/market/format";
import { StockBoard } from "./board";

export const metadata = { title: "Market" };

export default async function Market() {
  const me = await requireMe();
  const [{ book, ctx, netWorth, available }, instruments] = await Promise.all([portfolio(me.id), getInstruments()]);
  const { now } = ctx;
  // change today: against the last snapshot before the day on screen
  const base = now.status === "open" ? now.completed : now.completed - 1;
  const { data: snap } = await createAdminClient().from("market_snapshots").select("net_worth").eq("user_id", me.id).eq("day", base).maybeSingle();
  const change = snap ? netWorth - Number(snap.net_worth) : null;
  const held = [...new Set([...book.positions.values()].map((p) => p.instrument_id))];

  return (
    <div className="flex flex-col gap-10">
      {now.status === "unstarted" && (
        <Notice tone="info">The replay hasn’t started yet. {isAdmin(me) ? <>Start it from <Link href="/admin/market" className="underline">Admin → Market</Link>.</> : "You’ll see an announcement when it opens."}</Notice>
      )}
      {book.acc.liquidated_day != null && (
        <Notice tone="error">Your account was liquidated on Day {book.acc.liquidated_day} after losses wiped out your net worth. Ask an admin to reset it.</Notice>
      )}

      {/* focal block: your money */}
      <section aria-labelledby="me-h" className="grid grid-cols-2 gap-px border border-line bg-line lg:grid-cols-[2fr_1fr_1fr_1fr]">
        <div className="col-span-2 bg-night p-5 md:p-6 lg:col-span-1">
          <h2 id="me-h" className="label text-orange">Your net worth</h2>
          <p className="num mt-1 text-4xl font-bold md:text-5xl">{inr(netWorth)}</p>
          <p className="mt-1 text-sm text-muted">After loans. Private to you.</p>
        </div>
        <Stat label="Today">
          {change == null ? "—" : <span className={change >= 0 ? "text-bone" : "text-red"}>{signed(change)}<span className="block text-sm">{pct(change / Math.max(1, Number(snap!.net_worth)))}</span></span>}
        </Stat>
        <Stat label="Available to trade">{inr(Math.max(0, available))}</Stat>
        <Stat label="Loan" className="col-span-2 lg:col-span-1">{book.acc.loan ? inr(book.acc.loan) : "None"}</Stat>
      </section>

      {/* only stocks that have listed: future listings would give the timeline away */}
      <StockBoard instruments={instruments.filter((i) => i.first_day <= now.day)} held={held} />

      <p className="text-sm text-muted">
        Prices replay a real market from the past, with the names changed and the prices scaled. Four trading days play each day, from 09:00 to 21:00 IST.{" "}
        <Link href="/guide#market-h" className="underline underline-offset-4 hover:text-bone">How it works</Link>
      </p>
    </div>
  );
}

const Stat = ({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) => (
  <div className={cx("bg-night p-4 md:p-6", className)}>
    <p className="label">{label}</p>
    <div className="num mt-2 text-lg font-semibold md:text-xl">{children}</div>
  </div>
);
