import Link from "next/link";
import { requireMe } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/server";
import { Avatar, Empty, Tag, cx } from "@/components/ui";
import { leaderboard } from "@/lib/market/engine";
import { recordWeekWinners } from "@/lib/market/funds";
import { after } from "next/server";
import { inr, pct, signed } from "@/lib/market/format";

export const metadata = { title: "The board · Market" };

const PERIODS = { week: "This week", month: "This month", all: "All time" } as const;
type Period = keyof typeof PERIODS;
const href = (period: Period, groups: boolean) => {
  const q = new URLSearchParams({ ...(period !== "week" && { period }), ...(groups && { view: "groups" }) }).toString();
  return "/market/leaderboard" + (q ? "?" + q : "");
};
const TAB = "min-h-11 border px-3 py-2.5 font-display text-sm font-semibold uppercase tracking-[0.08em]";

export default async function Leaderboard({ searchParams }: PageProps<"/market/leaderboard">) {
  const me = await requireMe();
  const { period: p, view } = await searchParams;
  const period: Period = p === "month" || p === "all" ? p : "week";
  const byGroup = view === "groups";
  const admin = createAdminClient();
  const [board, people, groups] = await Promise.all([
    leaderboard(),
    admin.from("profiles").select("id, display_name, status"),
    admin.from("groups").select("id, name, group_members(user_id)").order("name"),
  ]);
  after(() => recordWeekWinners().catch((e) => console.error("week winners", e))); // every account is caught up by now
  const name = new Map((people.data ?? []).filter((x) => x.status === "active").map((x) => [x.id, x.display_name]));
  const rows = board.rows.filter((r) => name.has(r.user_id)).map((r) => {
    const gain = period === "week" ? r.week : period === "month" ? r.month : r.netWorth - board.startingCash;
    const base = period === "week" ? r.weekBase : period === "month" ? r.monthBase : board.startingCash;
    return { ...r, gain, ratio: gain / base };
  }).sort((a, b) => (period === "all" ? b.netWorth - a.netWorth : b.gain - a.gain));

  // groups: average over every active member; someone who hasn't opened the market counts as 0%, so size gives no edge
  const byUser = new Map(rows.map((r) => [r.user_id, r]));
  const teams = (groups.data ?? []).map((g) => {
    const ids = g.group_members.map((m) => m.user_id).filter((id) => name.has(id));
    const avg = (f: (id: string) => number) => (ids.length ? ids.reduce((s, id) => s + f(id), 0) / ids.length : 0);
    return {
      id: g.id, name: g.name, members: ids.length, traders: ids.filter((id) => byUser.has(id)).length,
      ratio: avg((id) => byUser.get(id)?.ratio ?? 0), gain: avg((id) => byUser.get(id)?.gain ?? 0), mine: ids.includes(me.id),
    };
  }).filter((t) => t.members > 0).sort((a, b) => b.ratio - a.ratio);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl">The board</h1>
          <p className="mt-1 max-w-2xl text-muted">
            {byGroup
              ? `Groups ranked by their members’ average growth ${period === "week" ? "since Monday" : period === "month" ? "since the 1st" : "since the start"}. Every member counts, and anyone who hasn’t traded counts as 0%, so get your whole group playing.`
              : <>{period === "all" ? "Ranked by net worth after loans." : `Ranked by how much net worth (after loans) grew ${period === "week" ? "since Monday" : "since the 1st"}, IST.`} Only totals are shown. Trades stay private.</>}
          </p>
        </div>
        <div className="flex flex-wrap gap-4">
          <nav aria-label="Rank people or groups" className="flex gap-1">
            {([[false, "People"], [true, "Groups"]] as const).map(([g, label]) => (
              <Link key={label} href={href(period, g)} aria-current={byGroup === g ? "page" : undefined} className={cx(TAB, byGroup === g ? "border-orange text-orange" : "border-line text-muted hover:text-bone")}>{label}</Link>
            ))}
          </nav>
          <nav aria-label="Leaderboard period" className="flex gap-1">
            {(Object.keys(PERIODS) as Period[]).map((k) => (
              <Link key={k} href={href(k, byGroup)} aria-current={period === k ? "page" : undefined} className={cx(TAB, period === k ? "border-orange text-orange" : "border-line text-muted hover:text-bone")}>
                {PERIODS[k]}
              </Link>
            ))}
          </nav>
        </div>
      </div>

      {byGroup ? (
        teams.length === 0 ? (
          <Empty title="No groups with members yet">Group standings appear once admins add members to groups.</Empty>
        ) : (
          <ol className="divide-y divide-line border-y border-line">
            {teams.map((t, _, all) => { const rank = all.findIndex((x) => x.ratio === t.ratio); return (
              <li key={t.id} className={cx("grid grid-cols-[2.5rem_1fr_auto] items-center gap-3 py-3 sm:grid-cols-[3rem_1fr_10rem_10rem]", t.mine && "bg-raise")}>
                <span className={cx("num text-center text-xl font-bold", rank < 3 ? "text-orange" : "text-muted")}>{rank + 1}</span>
                <span className="min-w-0">
                  <span className="block truncate">{t.name}{t.mine && <span className="text-muted"> (your group)</span>}</span>
                  <span className="text-sm text-muted">{t.traders} of {t.members} member{t.members === 1 ? "" : "s"} trading</span>
                </span>
                <span className="num hidden text-right text-sm text-muted sm:block">avg {signed(t.gain)}</span>
                <span className={cx("num text-right text-lg", t.ratio >= 0 ? "text-bone" : "text-red")}>{pct(t.ratio)}</span>
              </li>
            ); })}
          </ol>
        )
      ) : rows.length === 0 ? (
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
