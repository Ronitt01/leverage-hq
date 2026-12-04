import { requireMe } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/server";
import { Empty, Field, Input, SectionTitle, Tag } from "@/components/ui";
import { ActionForm } from "@/components/form";
import { simTime } from "@/lib/market/clock";
import { getInstruments } from "@/lib/market/data";
import { portfolio } from "@/lib/market/engine";
import { inr, price, qty as fmtQty } from "@/lib/market/format";
import { borrowAction, repayAction } from "../actions";
import { CancelOrder, ShareTrade } from "../order-buttons";
import { Positions, RefreshWhileOpen } from "./holdings";

export const metadata = { title: "Portfolio · Market" };

const KIND: Record<string, string> = { start: "Start", trade: "Trade", charges: "Charges", interest: "Interest", borrow: "Loan", repay: "Repayment", demerger: "Demerger", reset: "Reset" };

export default async function Portfolio() {
  const me = await requireMe();
  const [{ book, ctx, netWorth, available, opens }, instruments] = await Promise.all([portfolio(me.id), getInstruments()]);
  const inst = new Map(instruments.map((i) => [i.id, i]));
  const db = createAdminClient();
  const [orders, ledger] = await Promise.all([
    db.from("market_orders").select("id, instrument_id, side, product, type, qty, limit_price, fill_price, status, day, minute, filled_minute, charges, reason, shared_message_id")
      .eq("user_id", me.id).neq("status", "open").order("id", { ascending: false }).limit(30),
    db.from("market_ledger").select("id, day, kind, amount, loan_change, note").eq("user_id", me.id).order("id", { ascending: false }).limit(40),
  ]);
  const rows = (p: "CNC" | "MIS") => [...book.positions.values()].filter((x) => x.product === p)
    .map((x) => ({ id: x.instrument_id, code: inst.get(x.instrument_id)!.code, name: inst.get(x.instrument_id)!.name, qty: x.qty, avg: x.avg_price, pending: opens.get(x.instrument_id) }))
    .sort((a, b) => a.code.localeCompare(b.code));
  const open = book.open.filter((o) => o.status === "open");
  const { rules } = ctx;

  return (
    <div className="flex flex-col gap-12">
      {open.length > 0 && <RefreshWhileOpen />}

      <section aria-labelledby="funds-h" className="grid gap-8 lg:grid-cols-[1fr_1fr]">
        <div>
          <SectionTitle id="funds-h">Funds</SectionTitle>
          <dl className="grid grid-cols-2 gap-px border border-line bg-line">
            {([
              ["Net worth (after loans)", inr(netWorth), true],
              ["Cash", inr(book.acc.cash), false],
              ["Available to trade", inr(Math.max(0, available)), false],
              ["Loan owed", book.acc.loan ? inr(book.acc.loan) : "None", false],
            ] as const).map(([k, v, focal]) => (
              <div key={k} className="bg-night p-4">
                <dt className={focal ? "label text-orange" : "label"}>{k}</dt>
                <dd className={focal ? "num mt-1 text-2xl font-bold" : "num mt-1 text-lg"}>{v}</dd>
              </div>
            ))}
          </dl>
          {book.acc.resets > 0 && <p className="mt-3 text-sm text-muted">Reset {book.acc.resets} time{book.acc.resets > 1 ? "s" : ""} by an admin. The leaderboard shows this.</p>}
        </div>
        <div>
          <SectionTitle>Loan</SectionTitle>
          <p className="mb-4 text-sm text-muted">
            Borrow up to {inr(rules.loan_limit)} in total. Interest is {rules.loan_rate_pct}% per trading day, added to what you owe at each close, so it compounds fast: four trading days pass every real day.
          </p>
          <div className="grid gap-6 sm:grid-cols-2">
            <ActionForm action={borrowAction} submit="Borrow" variant="secondary" small>
              <Field label="Borrow (₹)" name="amount"><Input name="amount" type="number" inputMode="decimal" min={1} step="any" required className="num" /></Field>
            </ActionForm>
            <ActionForm action={repayAction} submit="Repay" variant="secondary" small>
              <Field label="Repay (₹)" name="amount"><Input name="amount" type="number" inputMode="decimal" min={1} step="any" required className="num" /></Field>
            </ActionForm>
          </div>
        </div>
      </section>

      <section aria-labelledby="hold-h">
        <SectionTitle id="hold-h">Holdings</SectionTitle>
        {rows("CNC").length ? <Positions rows={rows("CNC")} /> : <Empty title="No holdings">Buy with Delivery to keep shares overnight.</Empty>}
      </section>

      <section aria-labelledby="mis-h">
        <SectionTitle id="mis-h">Intraday positions</SectionTitle>
        {rows("MIS").length ? <Positions rows={rows("MIS")} intraday /> : <Empty title="No intraday positions">Intraday buys use {rules.mis_leverage}× leverage and close at 15:20.</Empty>}
      </section>

      <section aria-labelledby="open-h">
        <SectionTitle id="open-h">Open orders</SectionTitle>
        {open.length ? (
          <ul className="divide-y divide-line border-y border-line">
            {open.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span>{o.side === "buy" ? "Buy" : "Sell"} {fmtQty(o.qty)} <strong className="font-display">{inst.get(o.instrument_id)?.code}</strong> at ₹{price(o.limit_price!)} · {o.product === "MIS" ? "intraday" : "delivery"} <span className="label ml-2">placed {simTime(o.minute)}</span></span>
                <CancelOrder id={o.id!} />
              </li>
            ))}
          </ul>
        ) : <Empty title="No open orders">Limit orders wait here until they fill or the day closes.</Empty>}
      </section>

      <section aria-labelledby="hist-h">
        <SectionTitle id="hist-h">Order history</SectionTitle>
        <p className="-mt-2 mb-4 text-sm text-muted">Your trades are private. Share one and it’s posted in #trades with your name.</p>
        {orders.data?.length ? (
          <ul className="divide-y divide-line border-y border-line">
            {orders.data.map((o) => {
              const i = inst.get(o.instrument_id);
              return (
                <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <span className="text-sm">
                    <span className="label mr-2">Day {o.day}{o.filled_minute != null && ` · ${simTime(Number(o.filled_minute))}`}</span>
                    {o.status === "filled" ? (
                      <>{o.side === "buy" ? "Bought" : "Sold"} {fmtQty(o.qty)} <strong className="font-display">{i?.code}</strong> at ₹{price(o.fill_price!)} · {o.product === "MIS" ? "intraday" : "delivery"} · charges {inr(Number(o.charges ?? 0))}
                        {o.reason === "square_off" && <> <Tag>Auto square-off</Tag></>}{o.reason === "liquidation" && <> <Tag tone="red">Liquidation</Tag></>}</>
                    ) : (
                      <span className="text-muted">{o.side === "buy" ? "Buy" : "Sell"} {fmtQty(o.qty)} {i?.code} at ₹{price(o.limit_price ?? 0)} · {o.reason === "expired" ? "expired at the close" : "cancelled"}</span>
                    )}
                  </span>
                  {o.status === "filled" && !o.reason && <ShareTrade id={o.id} shared={!!o.shared_message_id} />}
                </li>
              );
            })}
          </ul>
        ) : <Empty title="No trades yet">Pick a stock on the Stocks tab to place your first order.</Empty>}
      </section>

      <section aria-labelledby="ledger-h">
        <SectionTitle id="ledger-h">Account activity</SectionTitle>
        {ledger.data?.length ? (
          <table className="data-table">
            <thead><tr><th>Day</th><th>What</th><th className="r">Cash</th><th className="r hidden sm:table-cell">Loan</th></tr></thead>
            <tbody>
              {ledger.data.map((l) => (
                <tr key={l.id}>
                  <td className="num text-sm text-muted">{l.day}</td>
                  <td className="text-sm"><span className="label mr-2">{KIND[l.kind] ?? l.kind}</span>{l.note}</td>
                  <td className={`r num text-sm ${Number(l.amount) < 0 ? "text-red" : ""}`}>{Number(l.amount) ? inr(Number(l.amount)) : "—"}</td>
                  <td className="r num hidden text-sm text-muted sm:table-cell">{Number(l.loan_change) ? inr(Number(l.loan_change)) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <Empty title="No activity yet" />}
      </section>
    </div>
  );
}
