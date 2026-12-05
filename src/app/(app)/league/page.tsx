import Link from "next/link";
import { requireMe, isAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ButtonLink, Empty, PageHeader, SectionTitle, Tag, cx } from "@/components/ui";
import { LocalTime } from "@/components/local-time";
import { BADGE_LABEL, CHALLENGE_LABEL, fmtNum } from "@/lib/format";

export const metadata = { title: "Skill League" };

type Challenge = { id: string; title: string; type: keyof typeof CHALLENGE_LABEL; max_points: number; opens_at: string; closes_at: string };
type Sub = { challenge_id: string; status: string; final_score: number | null; attempt: number };

export default async function LeaguePage() {
  const me = await requireMe();
  const db = await createClient();
  const [challenges, subs, members, groups, badges] = await Promise.all([
    db.from("challenges").select("id, title, type, max_points, opens_at, closes_at").order("closes_at"),
    db.from("submissions").select("challenge_id, status, final_score, attempt").eq("user_id", me.id),
    db.from("member_points").select("user_id, display_name, total_points, week_points"),
    db.from("group_points").select("group_id, name, members, avg_points, avg_week_points").order("avg_points", { ascending: false }),
    db.from("user_badges").select("badge, awarded_at, user_id, user:profiles!user_id(display_name)").order("awarded_at", { ascending: false }),
  ]);
  if (challenges.error || members.error) throw new Error("Could not load the Skill League.");

  const now = new Date().getTime();
  const all = (challenges.data ?? []) as Challenge[];
  const open = all.filter((c) => Date.parse(c.opens_at) <= now && Date.parse(c.closes_at) > now);
  const upcoming = all.filter((c) => Date.parse(c.opens_at) > now);
  const closed = all.filter((c) => Date.parse(c.closes_at) <= now).reverse();
  const mine = (subs.data ?? []) as Sub[];

  const status = (id: string) => {
    const s = mine.filter((x) => x.challenge_id === id);
    if (!s.length) return { label: "Not started", tone: "default" as const };
    const scored = s.filter((x) => x.status === "scored");
    if (scored.length) return { label: `Scored ${fmtNum(Math.max(...scored.map((x) => Number(x.final_score))))}`, tone: "orange" as const };
    return { label: "Submitted · awaiting score", tone: "default" as const };
  };

  const ppl = members.data ?? [];
  const week = [...ppl].sort((a, b) => Number(b.week_points) - Number(a.week_points)).slice(0, 10);
  const season = [...ppl].sort((a, b) => Number(b.total_points) - Number(a.total_points)).slice(0, 10);

  return (
    <div className="flex flex-col gap-12">
      <PageHeader eyebrow="Finance Skill League" title="Compete on judgment, not luck.">
        {isAdmin(me) && <ButtonLink href="/league/manage" variant="secondary">Manage challenges</ButtonLink>}
      </PageHeader>

      <section aria-labelledby="open">
        <SectionTitle id="open">Open now</SectionTitle>
        {open.length ? (
          <ul className="grid gap-px border border-line bg-line md:grid-cols-2">
            {open.map((c) => {
              const s = status(c.id);
              return (
                <li key={c.id} className="flex flex-col gap-3 bg-night p-6 md:last:odd:col-span-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Tag>{CHALLENGE_LABEL[c.type]}</Tag>
                    <Tag tone={s.tone}>{s.label}</Tag>
                  </div>
                  <h3 className="text-xl"><Link href={`/league/${c.id}`} className="hover:text-orange">{c.title}</Link></h3>
                  <div className="mt-auto flex items-end justify-between gap-4 pt-2">
                    <p className="text-sm text-muted">Closes <LocalTime iso={c.closes_at} /></p>
                    <p className="text-right"><span className="num text-3xl font-bold text-orange">{c.max_points}</span> <span className="label">pts</span></p>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <Empty title="No challenge is open right now">New challenges open every week. You’ll get a notification when the next one starts.</Empty>
        )}
      </section>

      <section aria-labelledby="leaderboard-title" id="leaderboard" className="scroll-mt-24">
        <SectionTitle id="leaderboard-title">Leaderboard</SectionTitle>
        <div className="grid gap-10 lg:grid-cols-2">
          <Board title="This week" rows={week.map((p) => ({ id: p.user_id, name: p.display_name, pts: Number(p.week_points) }))} meId={me.id} />
          <Board title="Season" rows={season.map((p) => ({ id: p.user_id, name: p.display_name, pts: Number(p.total_points) }))} meId={me.id} />
          <div className="lg:col-span-2">
            <h3 className="label mb-3">Groups · average per member</h3>
            {groups.data?.length ? (
              <table className="data-table">
                <thead><tr><th scope="col">#</th><th scope="col">Group</th><th scope="col" className="r">Week</th><th scope="col" className="r">Season</th></tr></thead>
                <tbody>
                  {groups.data.map((g, i) => (
                    <tr key={g.group_id}>
                      <td className="num text-muted">{i + 1}</td>
                      <td>{g.name}<span className="block text-sm text-muted">{g.members} member{g.members === 1 ? "" : "s"}</span></td>
                      <td className="r num">{fmtNum(Number(g.avg_week_points), 1)}</td>
                      <td className="r num">{fmtNum(Number(g.avg_points), 1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <Empty title="No groups yet" />}
            <Link href="/market/leaderboard?view=groups" className="label mt-3 inline-block text-bone hover:text-orange">Groups in the market</Link>
          </div>
        </div>
        <p className="mt-4 text-sm text-muted">Points count your best scored attempt per challenge. Group scores average every member, so group size gives no advantage.</p>
      </section>

      {(upcoming.length > 0 || closed.length > 0) && (
        <div className="grid gap-10 lg:grid-cols-2">
          {upcoming.length > 0 && (
            <section aria-labelledby="upcoming">
              <SectionTitle id="upcoming">Upcoming</SectionTitle>
              <ChallengeList items={upcoming} when={(c) => <>Opens <LocalTime iso={c.opens_at} /></>} />
            </section>
          )}
          {closed.length > 0 && (
            <section aria-labelledby="closed">
              <SectionTitle id="closed">Closed</SectionTitle>
              <ChallengeList items={closed.slice(0, 10)} when={(c) => status(c.id).label} />
            </section>
          )}
        </div>
      )}

      <section aria-labelledby="badges" id="badges" className="scroll-mt-24">
        <SectionTitle id="badges-title">Badges</SectionTitle>
        <ul className="grid gap-px border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
          {(Object.keys(BADGE_LABEL) as (keyof typeof BADGE_LABEL)[]).map((b) => {
            const holders = (badges.data ?? []).filter((x) => x.badge === b);
            return (
              <li key={b} className="bg-night p-5">
                <p className="font-display text-lg font-semibold">{BADGE_LABEL[b]}</p>
                {holders.length ? (
                  <ul className="mt-2 text-sm">
                    {holders.map((h) => (
                      <li key={h.user_id} className={cx(h.user_id === me.id && "text-gold")}>
                        {(h.user as unknown as { display_name: string } | null)?.display_name}{h.user_id === me.id && " (you)"}
                      </li>
                    ))}
                  </ul>
                ) : <p className="mt-2 text-sm text-muted">Not awarded yet.</p>}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

function Board({ title, rows, meId }: { title: string; rows: { id: string; name: string; pts: number }[]; meId: string }) {
  const scored = rows.filter((r) => r.pts > 0);
  return (
    <div>
      <h3 className="label mb-3">{title}</h3>
      {scored.length ? (
        <table className="data-table">
          <thead><tr><th scope="col">Rank</th><th scope="col">Member</th><th scope="col" className="r">Pts</th></tr></thead>
          <tbody>
            {scored.map((r) => {
              const rank = 1 + scored.filter((x) => x.pts > r.pts).length; // ties share a rank
              const top = rank === 1;
              return (
                <tr key={r.id} aria-current={r.id === meId ? "true" : undefined}>
                  <td className={cx("num", top ? "font-bold text-gold" : "text-muted")}>{top ? "1st" : rank}</td>
                  <td className={cx(top && "text-gold", r.id === meId && "font-bold")}>{r.name}{r.id === meId && <span className="label ml-2">you</span>}</td>
                  <td className={cx("r num", top && "font-bold text-gold")}>{fmtNum(r.pts)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : <Empty title="No points yet">Scores appear here once challenges are scored.</Empty>}
    </div>
  );
}

function ChallengeList({ items, when }: { items: Challenge[]; when: (c: Challenge) => React.ReactNode }) {
  return (
    <ul className="divide-y divide-line border-y border-line">
      {items.map((c) => (
        <li key={c.id}>
          <Link href={`/league/${c.id}`} className="flex items-start justify-between gap-4 py-3 hover:text-orange">
            <span>
              <span className="block">{c.title}</span>
              <span className="label">{CHALLENGE_LABEL[c.type]}</span>
            </span>
            <span className="shrink-0 text-right text-sm text-muted">{when(c)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
