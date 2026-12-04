import Link from "next/link";
import { requireMe } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/server";
import { Avatar, Empty, Tag, cx } from "@/components/ui";
import { leaderboard } from "@/lib/market/engine";
import { inr, pct, signed } from "@/lib/market/format";

export const metadata = { title: "Leaderboard · Market" };

const PERIODS = { week: "This week", month: "This month", all: "All time" } as const;
type Period = keyof typeof PERIODS;

export default async function Leaderboard({ searchParams }: PageProps<"/market/leaderboard">) {
  const me = await requireMe();
  const p = (await searchParams).period;
  const period: Period = p === "month" || p === "all" ? p : "week";
  const [board, people] = await Promise.all([
    leaderboard(),
    createAdminClient().from("profiles").select("id, display_name, status"),
  ]);
  const name = new Map((people.data ?? []).filter((x) => x.status === "active").map((x) => [x.id, x.display_name]));
  const rows = board.rows.filter((r) => name.has(r.user_id)).map((r) => {
    const gain = period === "week" ? r.week : period === "month" ? r.month : r.netWorth - board.startingCash;
    const base = period === "week" ? r.weekBase : period === "month" ? r.monthBase : board.startingCash;
    return { ...r, gain, ratio: gain / base };
  }).sort((a, b) => (period === "all" ? b.netWorth - a.netWorth : b.gain - a.gain));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl">Leaderboard</h1>
          <p className="mt-1 max-w-2xl text-muted">
            {period === "all" ? "Ranked by net worth after loans." : `Ranked by how much net worth (after loans) grew ${period === "week" ? "since Monday" : "since the 1st"}, IST.`} Only totals are shown. Trades stay private.
          </p>
        </div>
        <nav aria-label="Leaderboard period" className="flex gap-1">
          {(Object.keys(PERIODS) as Period[]).map((k) => (
            <Link key={k} href={k === "week" ? "/market/leaderboard" : `/market/leaderboard?period=${k}`} aria-current={period === k ? "page" : undefined}
              className={cx("min-h-11 border px-3 py-2.5 font-display text-sm font-semibold uppercase tracking-[0.08em]", period === k ? "border-orange text-orange" : "border-line text-muted hover:text-bone")}>
              {PERIODS[k]}
            </Link>
          ))}
        </nav>
      </div>

      {rows.length === 0 ? (
        <Empty title="Nobody has traded yet">Members appear here after their first visit to the market.</Empty>
      ) : (
        <ol className="divide-y divide-line border-y border-line">
          {rows.map((r, i) => (
            <li key={r.user_id} className={cx("grid grid-cols-[2.5rem_1fr_auto] items-center gap-3 py-3 sm:grid-cols-[3rem_1fr_10rem_10rem]", r.user_id === me.id && "bg-raise")}>
              <span className={cx("num text-center text-xl font-bold", i < 3 ? "text-orange" : "text-muted")}>{i + 1}</span>
              <span className="flex min-w-0 items-center gap-3">
                <Avatar name={name.get(r.user_id)!} />
                <span className="min-w-0">
                  <span className="block truncate">{name.get(r.user_id)}{r.user_id === me.id && <span className="text-muted"> (you)</span>}</span>
                  <span className="flex flex-wrap gap-1.5">
                    {r.resets > 0 && <Tag tone="gold">Reset ×{r.resets}</Tag>}
                    {r.liquidated && <Tag tone="red">Liquidated</Tag>}
                  </span>
                </span>
              </span>
              <span className="num hidden text-right sm:block">{inr(r.netWorth)}</span>
              <span className={cx("num text-right", r.gain >= 0 ? "text-bone" : "text-red")}>
                {period === "all" ? <span className="sm:hidden">{inr(r.netWorth)}</span> : null}
                <span className={period === "all" ? "hidden sm:inline" : ""}>{signed(r.gain)}</span>
                <span className="block text-sm">{pct(r.ratio)}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
