import Link from "next/link";
import { notFound } from "next/navigation";
import { requireMe } from "@/lib/auth";
import { ActionForm } from "@/components/form";
import { Empty, Field, Input, SectionTitle, Select, Tag, cx } from "@/components/ui";
import { START_CASH, episodeOf } from "@/lib/market/history-episodes";
import { basket, close, days, getRun, lesson, worth } from "@/lib/market/history";
import { inr, pct, price, qty as fmtQty } from "@/lib/market/format";
import { lessonTradeAction, nextDayAction, startLessonAction } from "../actions";
import { LessonChart } from "../chart";

export async function generateMetadata({ params }: PageProps<"/market/history/[slug]">) {
  return { title: `${episodeOf((await params).slug)?.title ?? "Lesson"} · History` };
}

const longDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const shortDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

export default async function Lesson({ params, searchParams }: PageProps<"/market/history/[slug]">) {
  const me = await requireMe();
  const { slug } = await params;
  const e = episodeOf(slug);
  if (!e) notFound();
  const [l, r] = await Promise.all([lesson(slug), getRun(me.id, slug)]);
  const pick = String((await searchParams).s ?? "");
  const sel = e.stocks.find((s) => s.sym === pick) ?? e.stocks[0];
  const back = <Link href="/market/history" className="label hover:text-bone">← History lessons</Link>;

  if (!l) {
    return (
      <div className="flex flex-col gap-8">
        <header>{back}<h1 className="mt-2 text-3xl md:text-[2.5rem]">{e.title}</h1></header>
        <Empty title="Not loaded yet" plate={null}>An admin needs to load this lesson’s prices first.</Empty>
      </div>
    );
  }

  const i = r ? l.first + r.step : l.first;
  const total = days(l);
  const setup = e.setup.map((p) => <p key={p}>{p}</p>);

  if (!r) {
    return (
      <div className="flex max-w-2xl flex-col gap-8">
        <header>
          {back}
          <p className="label mt-4">{e.when}</p>
          <h1 className="mt-1 text-3xl md:text-[2.5rem]">{e.title}</h1>
        </header>
        <div className="flex flex-col gap-4 text-lg leading-relaxed">{setup}</div>
        <section aria-labelledby="cast-h">
          <SectionTitle id="cast-h">The stocks</SectionTitle>
          <ul className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
            {e.stocks.map((s) => <li key={s.sym}><span className="block font-semibold">{s.name}</span><span className="text-sm text-muted">{s.kind}</span></li>)}
          </ul>
        </section>
        <ActionForm action={startLessonAction} submit={`Start on ${longDate(e.start)}`} quiet reset={false}>
          <input type="hidden" name="slug" value={slug} />
        </ActionForm>
        <p className="text-sm text-muted">{total} trading days. No charges, no short selling. Prices are adjusted for later splits and bonuses.</p>
      </div>
    );
  }

  const value = worth(l, r, i);
  const rows = e.stocks.map((s) => {
    const c = close(l, s.sym, i);
    return { ...s, c, day: c / close(l, s.sym, i - 1) - 1, since: c / close(l, s.sym, l.first) - 1, held: r.holdings[s.sym] ?? 0 };
  });
  const cur = rows.find((x) => x.sym === sel.sym)!;
  const name = (sym: string) => e.stocks.find((s) => s.sym === sym)?.name ?? sym;
  const today = r.trades.filter((t) => t.step === r.step);

  if (r.finished) {
    const you = value / START_CASH - 1, all = basket(l, i);
    return (
      <div className="flex flex-col gap-10">
        <header>
          {back}
          <p className="label mt-4">{e.when} · Finished</p>
          <h1 className="mt-1 text-3xl md:text-[2.5rem]">{e.title}</h1>
        </header>
        <section aria-labelledby="result-h" className="grid gap-6 border-y border-line py-6 sm:grid-cols-3">
          <h2 id="result-h" className="sr-only">Your result</h2>
          <div><p className="label">You finished with</p><p className="num mt-1 text-3xl font-bold">{inr(value)}</p></div>
          <div><p className="label">Your return</p><p className={cx("num mt-1 text-3xl font-bold", you >= 0 ? "text-bone" : "text-red")}>{pct(you, 1)}</p></div>
          <div><p className="label">Holding all {e.stocks.length} equally</p><p className={cx("num mt-1 text-3xl font-bold", all >= 0 ? "text-muted" : "text-red")}>{pct(all, 1)}</p></div>
        </section>
        <div className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_24rem]">
          <section aria-labelledby="what-h" className="max-w-2xl">
            <SectionTitle id="what-h">What happened</SectionTitle>
            <div className="flex flex-col gap-4 text-lg leading-relaxed">{e.after.map((p) => <p key={p}>{p}</p>)}</div>
          </section>
          <section aria-labelledby="moves-h">
            <SectionTitle id="moves-h">{shortDate(e.start)} to {shortDate(e.end)}</SectionTitle>
            <ul className="divide-y divide-line border-y border-line">
              {[...rows].sort((a, b) => b.since - a.since).map((x) => (
                <li key={x.sym} className="flex items-baseline justify-between gap-3 py-2.5">
                  <span><span className="font-semibold">{x.name}</span> <span className="text-sm text-muted">{x.kind}</span></span>
                  <span className={cx("num", x.since >= 0 ? "text-bone" : "text-red")}>{pct(x.since, 1)}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
        <section aria-labelledby="yours-h">
          <SectionTitle id="yours-h">Your trades</SectionTitle>
          {r.trades.length ? (
            <ul className="num divide-y divide-line border-y border-line text-sm">
              {r.trades.map((t, n) => (
                <li key={n} className="grid grid-cols-[6rem_1fr_auto] gap-3 py-2">
                  <span className="label">{shortDate(l.dates[l.first + t.step])}</span>
                  <span>{t.side === "buy" ? "Bought" : "Sold"} {fmtQty(t.qty)} {name(t.sym)} at ₹{price(t.price)}</span>
                  <span className="text-muted">{inr(t.qty * t.price)}</span>
                </li>
              ))}
            </ul>
          ) : <p className="text-muted">You sat it out in cash, which kept your ₹10 lakh whole.</p>}
        </section>
        <ActionForm action={startLessonAction} submit="Play it again" variant="secondary" quiet reset={false} confirm="Start this lesson over? Your result here is replaced.">
          <input type="hidden" name="slug" value={slug} />
        </ActionForm>
      </div>
    );
  }

  const last = r.step + 1 >= total;
  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-end justify-between gap-6">
        <div>
          {back}
          <p className="label mt-4">{e.title} · Day {r.step + 1} of {total}</p>
          <h1 className="mt-1 text-3xl md:text-[2.5rem]">{longDate(l.dates[i])}</h1>
        </div>
        <ActionForm action={nextDayAction} submit={last ? "See how it ended" : "Next day →"} quiet reset={false} className="flex flex-col items-start gap-2 sm:items-end">
          <input type="hidden" name="slug" value={slug} />
        </ActionForm>
      </header>
      <div aria-hidden className="h-1 bg-raise"><div className="h-full bg-orange" style={{ width: `${((r.step + 1) / total) * 100}%` }} /></div>

      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-10">
          <section aria-labelledby="chart-h">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-3">
              <h2 id="chart-h" className="font-display text-xl font-semibold">{cur.name} <span className="text-sm font-normal text-muted">{cur.kind}</span></h2>
              <p className="num">₹{price(cur.c)} <span className={cx("text-sm", cur.day >= 0 ? "text-bone" : "text-red")}>{pct(cur.day)}</span></p>
            </div>
            <LessonChart bars={l.bars.get(sel.sym)!.slice(0, i + 1)} label={`${cur.name} daily prices up to ${longDate(l.dates[i])}`} />
          </section>

          <section aria-labelledby="stocks-h">
            <SectionTitle id="stocks-h">At today’s close</SectionTitle>
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead><tr><th>Stock</th><th className="r">Close</th><th className="r">Today</th><th className="r max-sm:hidden">Since start</th><th className="r">You hold</th></tr></thead>
                <tbody>
                  {rows.map((x) => (
                    <tr key={x.sym} className={cx("hover:bg-raise", x.sym === sel.sym && "bg-raise")}>
                      <td>
                        <Link href={`?s=${x.sym}`} scroll={false} aria-current={x.sym === sel.sym ? "true" : undefined} className="block hover:text-orange">
                          <span className="font-semibold">{x.name}</span> <span className="text-sm text-muted">{x.kind}</span>
                        </Link>
                      </td>
                      <td className="r num">₹{price(x.c)}</td>
                      <td className={cx("r num", x.day >= 0 ? "text-bone" : "text-red")}>{pct(x.day)}</td>
                      <td className={cx("r num max-sm:hidden", x.since >= 0 ? "text-bone" : "text-red")}>{pct(x.since)}</td>
                      <td className="r num">{x.held ? fmtQty(x.held) : <span className="text-muted">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <details className="group border-y border-line py-3">
            <summary className="flex min-h-9 cursor-pointer items-center justify-between font-display font-semibold">
              The setup <span aria-hidden className="label transition-transform duration-150 group-open:rotate-90">›</span>
            </summary>
            <div className="mt-3 flex max-w-2xl flex-col gap-3 text-muted">{setup}</div>
          </details>
        </div>

        <aside className="flex flex-col gap-8 self-start">
          <section aria-labelledby="money-h">
            <SectionTitle id="money-h">Your money</SectionTitle>
            <dl className="grid grid-cols-2 gap-y-2 text-sm">
              <dt className="text-muted">Worth</dt><dd className="num text-right text-base font-semibold">{inr(value)}</dd>
              <dt className="text-muted">Since you started</dt><dd className={cx("num text-right", value >= START_CASH ? "text-bone" : "text-red")}>{pct(value / START_CASH - 1)}</dd>
              <dt className="text-muted">Cash</dt><dd className="num text-right">{inr(r.cash)}</dd>
              <dt className="text-muted">Holding all equally</dt><dd className="num text-right text-muted">{pct(basket(l, i))}</dd>
            </dl>
          </section>

          <section aria-labelledby="trade-h" className="border border-line p-4">
            <h2 id="trade-h" className="font-display text-lg">Trade {cur.name}</h2>
            <p className="mt-1 mb-4 text-sm text-muted">
              Fills at today’s close, ₹{price(cur.c)}. Cash buys up to {fmtQty(Math.floor(r.cash / cur.c))}{cur.held ? `; you hold ${fmtQty(cur.held)}` : ""}. Pick another stock in the table.
            </p>
            {/* keyed by day and stock, so yesterday's "Bought ..." note doesn't linger */}
            <ActionForm key={`${r.step}:${cur.sym}`} action={lessonTradeAction} submit="Place trade" reset={false} className="flex flex-col gap-3">
              <input type="hidden" name="slug" value={slug} />
              <input type="hidden" name="sym" value={cur.sym} />
              <div className="grid grid-cols-2 gap-3">
                <Field label="Buy or sell" name="side">
                  <Select id="side" name="side" defaultValue="buy"><option value="buy">Buy</option><option value="sell" disabled={!cur.held}>Sell</option></Select>
                </Field>
                <Field label="Shares" name="qty"><Input name="qty" inputMode="numeric" required autoComplete="off" /></Field>
              </div>
            </ActionForm>
          </section>

          {today.length > 0 && (
            <section aria-labelledby="today-h">
              <SectionTitle id="today-h">Today’s trades</SectionTitle>
              <ul className="num flex flex-col gap-1 text-sm">
                {today.map((t, n) => <li key={n}><Tag tone={t.side === "buy" ? "default" : "orange"}>{t.side === "buy" ? "Bought" : "Sold"}</Tag> {fmtQty(t.qty)} {name(t.sym)} at ₹{price(t.price)}</li>)}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
