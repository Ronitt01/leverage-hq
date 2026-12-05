import Link from "next/link";
import { requireMe, isAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ButtonLink, Empty, Medal, SectionTitle, cx } from "@/components/ui";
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

  const meRow = ppl.find((p) => p.user_id === me.id);
  const myTotal = Number(meRow?.total_points ?? 0);
  const myRank = myTotal > 0 ? 1 + ppl.filter((p) => Number(p.total_points) > myTotal).length : null;
  const [hero, ...more] = open;
  const best = (id: string) => {
    const sc = mine.filter((x) => x.challenge_id === id && x.status === "scored").map((x) => Number(x.final_score));
    return sc.length ? fmtNum(Math.max(...sc)) : "–";
  };
  const daysLeft = (iso: string) => Math.max(0, Math.ceil((Date.parse(iso) - now) / 86_400_000));
  const started = (id: string) => mine.some((x) => x.challenge_id === id);
  const myBadges = new Set((badges.data ?? []).filter((b) => b.user_id === me.id).map((b) => b.badge as string));

  return (
    <div className="flex flex-col gap-16">
      <header className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <p className="label mb-2">Skill League</p>
          <h1 className="text-[2.25rem] leading-[1.05] md:text-[4rem] md:leading-none">Medals are struck, not given.</h1>
        </div>
        <div className="flex flex-wrap items-end gap-10">
          <div><p className="label">Your rank</p><p className="mt-1.5 font-display text-[1.75rem] font-bold">{myRank ? `#${myRank}` : "Off the board"}</p></div>
          <div><p className="label">Season points</p><p className="num mt-1.5 text-[1.75rem] font-bold">{fmtNum(myTotal)}</p></div>
          {isAdmin(me) && <ButtonLink href="/league/manage" variant="secondary" small>Manage calls</ButtonLink>}
        </div>
      </header>

      {hero ? (
        <section aria-labelledby="featured" className="chamfer chamfer-lg relative -mt-6 overflow-hidden [--edge:var(--color-line)] [--fill:var(--color-raise)]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/art/paddy-league.webp" alt="" aria-hidden className="absolute inset-0 hidden h-full w-full object-cover object-right md:block" />
          <div aria-hidden className="absolute inset-0 hidden bg-linear-to-r from-raise from-34% via-raise/50 via-48% to-transparent to-60% md:block" />
          <div className="relative flex max-w-lg flex-col gap-3.5 p-6 md:min-h-[440px] md:p-10">
            <span className="label">Open now · closes <LocalTime iso={hero.closes_at} /></span>
            <h2 id="featured" className="text-[1.75rem] leading-[1.1] md:text-[2.5rem] md:leading-[1.05]"><Link href={`/league/${hero.id}`} className="hover:text-orange">{hero.title}</Link></h2>
            <p className="leading-relaxed text-muted">A {CHALLENGE_LABEL[hero.type]} round. Your best scored attempt counts toward the week and the season.</p>
            <dl className="mt-2 flex gap-8">
              <div className="flex flex-col-reverse"><dt className="label text-[0.6875rem]">Points</dt><dd className="num text-[1.75rem] font-bold">{hero.max_points}</dd></div>
              <div className="flex flex-col-reverse"><dt className="label text-[0.6875rem]">Days left</dt><dd className="num text-[1.75rem] font-bold">{daysLeft(hero.closes_at)}</dd></div>
              <div className="flex flex-col-reverse"><dt className="label text-[0.6875rem]">Your best</dt><dd className="num text-[1.75rem] font-bold">{best(hero.id)}</dd></div>
            </dl>
            <div className="mt-3"><ButtonLink href={`/league/${hero.id}`}>{started(hero.id) ? "Open the call" : `Pull the lever · ${hero.max_points} pts`}</ButtonLink></div>
          </div>
        </section>
      ) : (
        <Empty title="No call is open right now." action={upcoming[0] ? <span className="text-sm text-muted">Next: {upcoming[0].title}, opens <LocalTime iso={upcoming[0].opens_at} /></span> : undefined}>New calls open every week. You’ll get a notification when the next one starts.</Empty>
      )}

      <div className="grid gap-16 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <section aria-labelledby="more">
          <SectionTitle id="more">More calls</SectionTitle>
          {more.length ? (
            <ul className="border-t border-line">
              {more.map((c) => {
                const st = status(c.id);
                return (
                  <li key={c.id} className="border-b border-line">
                    <Link href={`/league/${c.id}`} className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1 py-4.5 hover:text-orange">
                      <span className="font-display text-lg font-bold md:text-xl">{c.title}</span>
                      <span className="num text-right text-lg font-bold md:text-xl">{c.max_points}</span>
                      <span className="text-sm text-muted">{st.label === "Not started" ? <>Closes <LocalTime iso={c.closes_at} /></> : st.label}</span>
                      <span className="label text-right text-[0.6875rem]">{CHALLENGE_LABEL[c.type]}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : <Empty title="That’s the only call open." plate={null}>More open every week.</Empty>}
        </section>

        <section aria-labelledby="leaderboard-title" id="leaderboard" className="scroll-mt-24">
          <SectionTitle id="leaderboard-title" action={<span className="label">This week</span>}>The board</SectionTitle>
          <Board rows={week.map((p) => ({ id: p.user_id, name: p.display_name, pts: Number(p.week_points) }))} meId={me.id} />
        </section>
      </div>

      <section aria-labelledby="season-title">
        <SectionTitle id="season-title">Season book</SectionTitle>
        <div className="grid gap-12 lg:grid-cols-2">
          <div>
            <h3 className="label mb-3">Members</h3>
            <Board rows={season.map((p) => ({ id: p.user_id, name: p.display_name, pts: Number(p.total_points) }))} meId={me.id} />
          </div>
          <div>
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
            ) : <Empty title="No groups yet." plate={null} />}
            <Link href="/market/leaderboard?view=groups" className="label mt-3 inline-block text-bone hover:text-orange">Groups in the market</Link>
          </div>
        </div>
        <p className="mt-4 text-sm text-muted">Points count your best scored attempt per call. Group scores average every member, so group size gives no advantage.</p>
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

      <section aria-labelledby="badges-title" id="badges" className="scroll-mt-24">
        <SectionTitle id="badges-title" action={<Link href="/profile" className="label hover:text-bone">On your card</Link>}>The mint</SectionTitle>
        <ul className="mt-6 grid grid-cols-2 gap-y-8 sm:grid-cols-4">
          {(Object.keys(BADGE_LABEL) as (keyof typeof BADGE_LABEL)[]).map((b) => {
            const names = (badges.data ?? []).filter((x) => x.badge === b).map((h) => (h.user as unknown as { display_name: string } | null)?.display_name).filter(Boolean);
            const mineB = myBadges.has(b);
            return (
              <li key={b} className="flex justify-center">
                <Medal badge={b.replace("_", "-")} name={BADGE_LABEL[b]} earned={mineB} size={96}
                  hint={mineB ? "Struck · yours" : names.length ? `Struck by ${names.slice(0, 2).join(", ")}${names.length > 2 ? ` +${names.length - 2}` : ""}` : "Not struck yet"} />
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

function Board({ rows, meId }: { rows: { id: string; name: string; pts: number }[]; meId: string }) {
  const scored = rows.filter((r) => r.pts > 0);
  return (
    <div>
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
      ) : <Empty title="Nobody is on the board yet." plate={null}>Scores land here once calls are scored.</Empty>}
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
