import Link from "next/link";
import { requireMe } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/server";
import { finishedSince } from "@/lib/fun/games";
import { GAMES, SAVER_EVERY, SAVER_MAX, istDate, streakInfo, type Game } from "@/lib/fun/pure";
import { Empty, SectionTitle, Tag, cx } from "@/components/ui";
import { GAME_META } from "./parts";
import { NextGames } from "./countdown";

export const metadata = { title: "Fun Floor" };

const SHORT: Record<Game, string> = { chart: "Chart", hilo: "Hi/Lo", maths: "Maths" };

export default async function FunFloor() {
  const me = await requireMe();
  const today = istDate();
  const since = new Date(Date.parse(`${today}T00:00:00Z`) - 120 * 86_400_000).toISOString().slice(0, 10);
  const [plays, people] = await Promise.all([
    finishedSince(since),
    createAdminClient().from("profiles").select("id, display_name").eq("status", "active"),
  ]);
  const name = new Map((people.data ?? []).map((p) => [p.id as string, p.display_name as string]));

  // a day counts towards a streak when any game was finished that day
  const daysBy = new Map<string, string[]>();
  for (const p of plays) daysBy.set(p.user_id, [...(daysBy.get(p.user_id) ?? []), p.day]);
  const streaks = [...daysBy].map(([id, days]) => ({ id, n: streakInfo(days, today).n })).filter((s) => s.n > 0 && name.has(s.id))
    .sort((a, b) => b.n - a.n).slice(0, 10);
  const { n: mine, savers } = streakInfo(daysBy.get(me.id) ?? [], today);
  const playedToday = (daysBy.get(me.id) ?? []).includes(today);

  const todays = plays.filter((p) => p.day === today && name.has(p.user_id));
  const board = [...new Set(todays.map((p) => p.user_id))].map((id) => {
    const s = Object.fromEntries(todays.filter((p) => p.user_id === id).map((p) => [p.game, p.score])) as Partial<Record<Game, number>>;
    const games = GAMES.filter((g) => s[g] != null);
    return { id, s, played: games.length, share: games.reduce((t, g) => t + s[g]! / GAME_META[g].max, 0) };
  }).sort((a, b) => b.played - a.played || b.share - a.share);
  const myToday = board.find((r) => r.id === me.id)?.s ?? {};

  return (
    <div className="flex flex-col gap-12">
      <header className="flex flex-wrap items-end justify-between gap-6 border-b border-line pb-8">
        <div className="flex max-w-2xl flex-col gap-2">
          <span className="label">Fun Floor</span>
          <h1 className="text-3xl md:text-[2.5rem]">Three quick games a day.</h1>
          <p className="text-muted">Built from the market replay and finance basics. New games at midnight IST, the same for everyone, one go each.</p>
        </div>
        <p className="flex flex-col items-start sm:items-end">
          <span className="label">Your streak</span>
          <span className="num text-6xl font-bold leading-none text-orange">{mine}</span>
          <span className="text-sm text-muted">{mine === 0 ? "Finish any game today to start one" : playedToday ? `day${mine === 1 ? "" : "s"} in a row` : `day${mine === 1 ? "" : "s"}. Play today to keep it`}</span>
          <span className="mt-3 flex items-center gap-2 text-sm">
            <span className="label">Streak savers</span>
            <span aria-hidden="true" className="flex gap-1">
              {Array.from({ length: SAVER_MAX }, (_, i) => <span key={i} className={cx("block size-3 border", i < savers ? "border-orange bg-orange" : "border-muted")} />)}
            </span>
            <span className="sr-only">{savers} of {SAVER_MAX}</span>
          </span>
          <span className="max-w-64 text-xs text-muted sm:text-right">Every {SAVER_EVERY} days in a row earns one. It covers a day you miss.</span>
        </p>
      </header>

      <section aria-labelledby="games">
        <SectionTitle id="games" action={<span className="label">New games in <span className="text-bone"><NextGames /></span></span>}>Today’s games</SectionTitle>
        <ul className="grid gap-px border border-line bg-line md:grid-cols-3">
          {GAMES.map((g) => {
            const m = GAME_META[g], score = myToday[g];
            return (
              <li key={g} className="bg-night">
                <Link href={m.href} className="group flex h-full flex-col gap-4 p-6 transition-colors duration-150 hover:bg-raise">
                  <span className="flex items-center justify-between gap-3">
                    <span className="font-display text-xl font-semibold group-hover:text-orange">{m.title}</span>
                    {score != null ? <Tag tone="orange">Done</Tag> : <Tag>New</Tag>}
                  </span>
                  <span className="text-muted">{m.blurb}</span>
                  <span className="mt-auto label text-bone">
                    {score != null ? <>Your score <span className="num text-orange">{score}</span>{g === "hilo" ? " in a row" : ` / ${m.max}`}</> : "Play →"}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      <div className="grid gap-10 lg:grid-cols-[2fr_1fr]">
        <section aria-labelledby="today">
          <SectionTitle id="today">Today’s board</SectionTitle>
          {board.length ? (
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead><tr><th scope="col">#</th><th scope="col">Member</th>{GAMES.map((g) => <th key={g} scope="col" className="r">{SHORT[g]}</th>)}</tr></thead>
                <tbody>
                  {board.map((r, i) => (
                    <tr key={r.id}>
                      <td className="num text-muted">{i + 1}</td>
                      <td className={cx(r.id === me.id && "font-bold")}>{name.get(r.id)}{r.id === me.id && <span className="label ml-2">you</span>}</td>
                      {GAMES.map((g) => <td key={g} className="r num">{r.s[g] ?? <span className="text-muted">–</span>}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <Empty title="Nobody has played yet today">Be first on the board.</Empty>}
        </section>

        <section aria-labelledby="streaks">
          <SectionTitle id="streaks">Longest streaks</SectionTitle>
          {streaks.length ? (
            <table className="data-table">
              <thead><tr><th scope="col">Member</th><th scope="col" className="r">Days</th></tr></thead>
              <tbody>
                {streaks.map((s) => (
                  <tr key={s.id}>
                    <td className={cx(s.id === me.id && "font-bold")}>{name.get(s.id)}{s.id === me.id && <span className="label ml-2">you</span>}</td>
                    <td className="r num">{s.n}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <Empty title="No streaks yet">Finish any game to start one.</Empty>}
        </section>
      </div>
    </div>
  );
}
