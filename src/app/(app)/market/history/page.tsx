import Link from "next/link";
import { requireMe } from "@/lib/auth";
import { Tag, cx } from "@/components/ui";
import { EPISODES, START_CASH } from "@/lib/market/history-episodes";
import { basket, days, lesson, myRuns, worth } from "@/lib/market/history";
import { pct } from "@/lib/market/format";

export const metadata = { title: "History lessons · Market" };

export default async function History() {
  const me = await requireMe();
  const [runs, ...ls] = await Promise.all([myRuns(me.id), ...EPISODES.map((e) => lesson(e.slug))]);

  return (
    <div className="flex flex-col gap-10">
      <header className="max-w-2xl">
        <h1 className="text-3xl md:text-[2.5rem]">History lessons</h1>
        <p className="mt-3 text-muted">
          Famous days in the Indian market, with real companies and real dates. Play them a day at a time with ₹10 lakh of practice money.
          There’s no leaderboard and nothing to win, so looking up what happened next only spoils it for you.
        </p>
      </header>

      <ol className="divide-y divide-line border-y border-line">
        {EPISODES.map((e, n) => {
          const l = ls[n], r = runs.get(e.slug);
          const i = l && r ? l.first + (r.finished ? days(l) - 1 : r.step) : 0;
          const you = l && r ? worth(l, r, i) / START_CASH - 1 : 0;
          return (
            <li key={e.slug}>
              <Link href={`/market/history/${e.slug}`} className="group grid gap-x-6 gap-y-2 py-5 md:grid-cols-[3rem_minmax(0,1fr)_14rem] md:items-center">
                <span aria-hidden className="num font-display text-2xl font-bold text-muted max-md:hidden">{String(n + 1).padStart(2, "0")}</span>
                <span className="min-w-0">
                  <span className="label block">{e.when}</span>
                  <span className="mt-1 block font-display text-xl font-semibold group-hover:text-orange">{e.title}</span>
                  <span className="mt-1 block text-sm text-muted">{e.stocks.map((s) => s.name).join(", ")}</span>
                </span>
                <span className="md:text-right">
                  {!l ? <span className="text-sm text-muted">Not loaded yet</span>
                    : !r ? <span className="text-sm text-muted">{days(l)} days to play</span>
                    : r.finished ? (
                      <span className="flex flex-wrap items-center gap-2 md:justify-end">
                        <Tag>Finished</Tag>
                        <span className={cx("num", you >= 0 ? "text-bone" : "text-red")}>{pct(you, 1)}</span>
                        <span className="text-sm text-muted">vs {pct(basket(l, i), 1)} holding all</span>
                      </span>
                    ) : (
                      <span className="flex flex-wrap items-center gap-2 md:justify-end">
                        <Tag tone="orange">Day {r.step + 1} of {days(l)}</Tag>
                        <span className={cx("num text-sm", you >= 0 ? "text-bone" : "text-red")}>{pct(you, 1)}</span>
                      </span>
                    )}
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
      <p className="text-sm text-muted">Prices are adjusted for later splits and bonuses, so they won’t match old newspapers. The moves are real.</p>
    </div>
  );
}
