import { requireMe } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/server";
import { ActionForm } from "@/components/form";
import { Empty, Field, Input, SectionTitle, Select, Tag, cx } from "@/components/ui";
import { BARS, HOLD, bidsFor, currentDeal, pastDeals } from "@/lib/market/deals";
import { DEAL_SIZE, DEBTS, DEBT_COST, GAMES_OPEN, addDays } from "@/lib/market/games-pure";
import { ComingSoon } from "../coming-soon";
import { inrWhole, pct } from "@/lib/market/format";
import { fundAvailable, mutate } from "@/lib/market/engine";
import { MiniChart } from "../../fun/mini-chart";
import { Countdown } from "./countdown";
import { placeBid } from "../games-actions";

export const metadata = { title: "Deal room · Market" };

const crore = (rupees: number) => `₹${(rupees / 1e7).toLocaleString("en-IN", { maximumFractionDigits: 0 })} cr`;
/** Signed paise in lakh: deal profits run to lakhs, so paise are noise. */
const lakh = (p: number) => `${p > 0 ? "+" : p < 0 ? "−" : ""}₹${(Math.abs(p) / 1e7).toLocaleString("en-IN", { maximumFractionDigits: 1 })} L`;
const fmtWeek = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

export default async function DealRoom() {
  const me = await requireMe();
  if (!GAMES_OPEN) return <ComingSoon name="Deal room" />;
  const { week, deal } = await currentDeal();
  // past weeks first: settling one can change this member's fund
  const past = await pastDeals(week);
  const [bids, { book, ctx }, people] = await Promise.all([
    bidsFor(week), mutate(me.id),
    createAdminClient().from("profiles").select("id, display_name").eq("status", "active"),
  ]);
  const name = new Map((people.data ?? []).map((p) => [p.id as string, p.display_name as string]));
  const mine = bids.find((b) => b.user_id === me.id);
  const free = fundAvailable(book, ctx);
  const closes = Date.parse(`${addDays(week, 7)}T00:00:00+05:30`);
  const last = past[0];

  const makers = new Map<string, { won: number; profit: number }>();
  for (const w of past) if (w.winner) {
    const m = makers.get(w.winner.user_id) ?? { won: 0, profit: 0 };
    makers.set(w.winner.user_id, { won: m.won + 1, profit: m.profit + w.winner.profit });
  }
  const standings = [...makers].filter(([id]) => name.has(id)).sort((a, b) => b[1].profit - a[1].profit);

  return (
    <div className="flex flex-col gap-12">
      <header className="flex max-w-3xl flex-col gap-2">
        <h1 className="text-2xl md:text-3xl">Deal room</h1>
        <p className="text-muted">
          One company is for sale each week. You see its last {BARS} days, rebased so today is 100, and its sector, not its name.
          Send one sealed bid: the price, and how much of it you borrow. The highest bid wins when the week ends. Then the next{" "}
          {HOLD} replay days play out and the company is sold. Borrowing costs {DEBT_COST * 100}% and multiplies the result both ways. Your part of the price comes from your takeover fund, and the winner’s profit or loss goes back into it.
        </p>
      </header>

      {deal ? (
        <section aria-labelledby="deal" className="grid gap-8 lg:grid-cols-[3fr_2fr] [&>*]:min-w-0">
          <div className="flex flex-col gap-4">
            <SectionTitle id="deal" action={<Tag>{deal.sector}</Tag>}>This week’s company</SectionTitle>
            <div className="border border-line p-3"><MiniChart bars={deal.bars} label={`Last ${BARS} days of this week's company, ending at 100`} /></div>
            <dl className="grid grid-cols-3 gap-px border border-line bg-line">
              {([
                [`${BARS}-day return`, pct(deal.stats.ret, 1)],
                ["Volatility, yearly", `${(deal.stats.vol * 100).toFixed(0)}%`],
                ["Traded a day", crore(deal.stats.value)],
              ] as const).map(([k, v]) => (
                <div key={k} className="flex flex-col gap-1 bg-night p-3 md:p-4">
                  <dt className="label">{k}</dt>
                  <dd className="num text-lg md:text-xl">{v}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="flex flex-col gap-4">
            <SectionTitle id="bid" action={<span className="label">Closes in <span className="text-bone"><Countdown to={closes} /></span></span>}>Your bid</SectionTitle>
            <p className="text-sm text-muted">
              100 is today’s value of {inrWhole(DEAL_SIZE)}. Bid below 100 to buy at a discount, or above it if you think it’s going up.
              {" "}Your takeover fund has <span className="num text-bone">{inrWhole(Math.max(0, free))}</span> free.
              {mine ? <> Your bid now: <span className="num text-bone">{mine.price}</span> with <span className="num text-bone">{mine.debt}%</span> borrowed.</> : null}
            </p>
            <ActionForm action={placeBid} reset={false} submit={mine ? "Change bid" : "Send bid"} className="flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-4">
                <Field label="Price (100 = today)" name="price">
                  <Input name="price" type="number" inputMode="decimal" min={50} max={200} step={0.5} required defaultValue={mine?.price ?? 100} />
                </Field>
                <Field label="Borrowed (% of price)" name="debt">
                  <Select key={mine?.debt ?? 0} name="debt" defaultValue={String(mine?.debt ?? 0)}>
                    {DEBTS.map((d) => <option key={d} value={d}>{d}%</option>)}
                  </Select>
                </Field>
              </div>
            </ActionForm>
            <p className="label">{bids.length} sealed bid{bids.length === 1 ? "" : "s"} so far</p>
          </div>
        </section>
      ) : (
        <Empty title="No deal this week yet">The deal room opens once the market replay starts.</Empty>
      )}

      <div className="grid gap-10 lg:grid-cols-[2fr_1fr] [&>*]:min-w-0">
        <section aria-labelledby="result">
          <SectionTitle id="result" action={last && <span className="label">Week of {fmtWeek(last.week)}</span>}>Last week’s result</SectionTitle>
          {last ? (
            <div className="flex flex-col gap-4">
              <p>
                It was <span className="font-semibold">{last.deal.outcome.name}</span> <span className="text-muted">({last.deal.outcome.code})</span>.
                After {HOLD} days it was worth <span className={cx("num font-semibold", last.deal.outcome.exit < 100 && "text-red")}>{last.deal.outcome.exit.toFixed(1)}</span>.
                {last.winner ? <> {name.get(last.winner.user_id) ?? "A former member"} won at {last.winner.price}.</> : " Nobody bid."}
              </p>
              <div className="border border-line p-3"><MiniChart bars={last.deal.bars} after={last.deal.outcome.after} label={`${last.deal.outcome.name}: the ${BARS} days shown, then the ${HOLD} days after in orange`} /></div>
              {last.bids.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="data-table">
                    <thead><tr><th scope="col">Member</th><th scope="col" className="r">Bid</th><th scope="col" className="r">Borrowed</th><th scope="col" className="r">Return if won</th><th scope="col" className="r">Profit if won</th></tr></thead>
                    <tbody>
                      {last.bids.map((b) => (
                        <tr key={b.user_id}>
                          <td className={cx(b.user_id === me.id && "font-bold")}>
                            {name.get(b.user_id) ?? "A former member"}{b.user_id === me.id && <span className="label ml-2">you</span>}
                            {b.user_id === last.winner?.user_id && <span className="ml-2"><Tag tone="orange">Won</Tag></span>}
                          </td>
                          <td className="r num">{b.price}</td>
                          <td className="r num">{b.debt}%</td>
                          <td className={cx("r num", b.roe < 0 && "text-red")}>{pct(b.roe, 1)}</td>
                          <td className={cx("r num", b.profit < 0 && "text-red")}>{lakh(b.profit)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : <Empty title="No finished deals yet">Results show here after the first week closes.</Empty>}
        </section>

        <section aria-labelledby="makers">
          <SectionTitle id="makers">Dealmakers</SectionTitle>
          {standings.length ? (
            <div className="overflow-x-auto"><table className="data-table">
              <thead><tr><th scope="col">Member</th><th scope="col" className="r">Won</th><th scope="col" className="r">Profit</th></tr></thead>
              <tbody>
                {standings.map(([id, s]) => (
                  <tr key={id}>
                    <td className={cx(id === me.id && "font-bold")}>{name.get(id)}{id === me.id && <span className="label ml-2">you</span>}</td>
                    <td className="r num">{s.won}</td>
                    <td className={cx("r num", s.profit < 0 && "text-red")}>{lakh(s.profit)}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          ) : <Empty title="No deals won yet">Win a week’s deal to get on the board. Ranked by total profit, so overpaying costs you.</Empty>}
        </section>
      </div>
    </div>
  );
}
