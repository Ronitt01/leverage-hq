import Link from "next/link";
import { requireMe } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/server";
import { Empty, SectionTitle, Tag, cx } from "@/components/ui";
import { BOARD_FEE, CONTROL_PCT, FLOAT_VALUE, FUND_START, takeovers } from "@/lib/market/engine";
import { inr, inrWhole, pct, qty } from "@/lib/market/format";
import { settleDeals } from "@/lib/market/deals";
import { GAMES_OPEN, weekOf } from "@/lib/market/games-pure";
import { ComingSoon } from "../coming-soon";
import { istDate } from "@/lib/fun/pure";

export const metadata = { title: "Takeovers · Market" };

const crore = (p: number) => `₹${(p / 1e9).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} cr`;
const share = (n: number, float: number) => `${((n / float) * 100).toFixed(1)}%`;

export default async function Takeovers() {
  const me = await requireMe();
  if (!GAMES_OPEN) return <ComingSoon name="Takeovers" />;
  await settleDeals(weekOf(istDate())); // a finished deal pays into the fund shown here
  const [{ rows, earned, worth, fund, now }, people] = await Promise.all([
    takeovers(me.id),
    createAdminClient().from("profiles").select("id, display_name").eq("status", "active"),
  ]);
  const name = new Map((people.data ?? []).map((p) => [p.id as string, p.display_name as string]));
  const fee = (r: (typeof rows)[number]) => (r.price == null ? null : Math.round(BOARD_FEE * r.float * r.price));

  // contested first: controlled companies, then the ones with the biggest stakes building
  const list = [...rows].sort((a, b) => Number(!!b.controller) - Number(!!a.controller) || Math.max(b.top, b.challenger) / b.float - Math.max(a.top, a.challenger) / a.float || a.code.localeCompare(b.code));
  const mine = list.filter((r) => r.controller === me.id);
  const myWorth = worth.get(me.id) ?? FUND_START;
  // anyone who has used their fund, ranked on what it's worth now
  const moguls = [...worth].filter(([id, w]) => name.has(id) && (Math.abs(w - FUND_START) > 100 || earned.has(id) || rows.some((r) => r.controller === id)))
    .map(([id, w]) => ({ id, worth: w, companies: rows.filter((r) => r.controller === id).length, fees: earned.get(id) ?? 0 }))
    .sort((a, b) => b.worth - a.worth);

  return (
    <div className="flex flex-col gap-10">
      <header className="flex flex-wrap items-end justify-between gap-6">
        <div className="flex max-w-3xl flex-col gap-2">
          <h1 className="text-2xl md:text-3xl">Takeovers</h1>
          <p className="text-muted">
            You have a separate {crore(FUND_START)} takeover fund, apart from your trading account. Every company has a club float worth{" "}
            {crore(FLOAT_VALUE)} at its first price in the replay. Buy {CONTROL_PCT}% of it with the fund, and more than anyone else, and you
            control the company: pick “Takeover” on a stock’s order ticket. Each replay day you end in control pays a board fee of{" "}
            {(BOARD_FEE * 100).toFixed(2)}% of the float’s value into the fund. Anyone can buy you out, so watch the challengers.
          </p>
        </div>
        <dl className="flex gap-8">
          <div>
            <dt className="label">Your fund is worth</dt>
            <dd className="num font-display text-3xl font-bold text-orange">{crore(myWorth)}</dd>
            <dd className={cx("num text-sm", myWorth < FUND_START ? "text-red" : "text-muted")}>{pct(myWorth / FUND_START - 1)} since the start</dd>
          </div>
          <div>
            <dt className="label">Free to spend</dt>
            <dd className="num font-display text-3xl font-bold">{crore(fund)}</dd>
          </div>
        </dl>
      </header>

      <div className="grid gap-10 xl:grid-cols-[3fr_2fr] [&>*]:min-w-0">
        <section aria-labelledby="yours">
          <SectionTitle id="yours">Your companies</SectionTitle>
          {mine.length ? (
            <ul className={cx("grid gap-px border border-line bg-line", mine.length > 1 && "sm:grid-cols-2")}>
              {mine.map((r) => (
                <li key={r.id} className="flex flex-col gap-1 bg-night p-4">
                  <Link href={`/market/${r.code}`} className="font-display text-lg font-semibold hover:text-orange">{r.code}</Link>
                  <span className="text-sm text-muted">{r.name}</span>
                  <span className="mt-2 text-sm">You hold <span className="num text-orange">{share(r.top, r.float)}</span>, next biggest <span className="num">{share(r.challenger, r.float)}</span></span>
                  {fee(r) != null && <span className="text-sm text-muted">Earning about <span className="num text-bone">{inr(fee(r)!)}</span> a day</span>}
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="You don’t control any company yet">Open any stock, choose “Takeover” on the order ticket, and buy {CONTROL_PCT}% of its float. The table below shows how many shares that takes.</Empty>
          )}
        </section>

        <section aria-labelledby="moguls">
          <SectionTitle id="moguls">Moguls</SectionTitle>
          {moguls.length ? (
            <div className="overflow-x-auto"><table className="data-table">
              <thead><tr><th scope="col">Member</th><th scope="col" className="r">Fund</th><th scope="col" className="r">Controls</th><th scope="col" className="r">Fees</th></tr></thead>
              <tbody>
                {moguls.map((m) => (
                  <tr key={m.id}>
                    <td className={cx(m.id === me.id && "font-bold")}>{name.get(m.id)}{m.id === me.id && <span className="label ml-2">you</span>}</td>
                    <td className="r num whitespace-nowrap">{crore(m.worth)}</td>
                    <td className="r num">{m.companies}</td>
                    <td className="r num">{inrWhole(m.fees)}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          ) : <Empty title="No takeovers yet">Members show here once they use their fund. Ranked by what the fund is worth.</Empty>}
        </section>
      </div>

      <section aria-labelledby="companies">
        <SectionTitle id="companies" action={<span className="label">{now.completed >= 1 ? `Fees paid up to Day ${now.completed}` : "Fees start after Day 1"}</span>}>All companies</SectionTitle>
        {list.length ? (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Company</th>
                  <th scope="col">Controlled by</th>
                  <th scope="col" className="r">Leader</th>
                  <th scope="col" className="r">Challenger</th>
                  <th scope="col" className="r">You</th>
                  <th scope="col" className="r">Shares for control</th>
                  <th scope="col" className="r">Fee / day</th>
                </tr>
              </thead>
              <tbody>
                {list.map((r) => (
                  <tr key={r.id}>
                    <td><Link href={`/market/${r.code}`} className="font-semibold hover:text-orange">{r.code}</Link> <span className="hidden text-sm text-muted md:inline">{r.name}</span></td>
                    <td>{r.controller ? (r.controller === me.id ? <Tag tone="orange">You</Tag> : name.get(r.controller) ?? "A former member") : <span className="text-muted">Open</span>}</td>
                    <td className="r num">{r.controller ? share(r.top, r.float) : "–"}</td>
                    <td className="r num">{r.challenger ? share(r.challenger, r.float) : "–"}</td>
                    <td className={cx("r num", r.mine > 0 && "text-orange")}>{r.mine ? share(r.mine, r.float) : "–"}</td>
                    <td className="r num">{qty(r.min)}</td>
                    <td className="r num">{fee(r) == null ? "–" : inr(fee(r)!)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty title="No companies listed yet">Companies appear once the market replay starts.</Empty>}
        <p className="mt-3 text-sm text-muted">Only the controller’s name is shown. Challengers stay anonymous. Control changes on the day the shares change hands; intraday (MIS) shares don’t count.</p>
      </section>
    </div>
  );
}
