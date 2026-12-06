import Link from "next/link";
import { redirect } from "next/navigation";
import { requireMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ButtonLink, Empty, Flap, PaddyStage, SectionTitle, Tape, cx } from "@/components/ui";
import { MedalNews } from "@/components/medal-moments";
import { leagueWeeks } from "@/lib/league-weeks";
import { BADGE_LABEL, fmtDate, CHALLENGE_LABEL } from "@/lib/format";
import { LocalTime } from "@/components/local-time";
import { getNow } from "@/lib/market/data";
import { simTime } from "@/lib/market/clock";
import { tapeItems } from "@/lib/market/tape";
import { RsvpButtons } from "./events/rsvp-buttons";

export const metadata = { title: "The Desk" };

const WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
const live = (n: number) => `${WORDS[n] ?? n} ${n === 1 ? "call is" : "calls are"} live`;
const IST = "Asia/Kolkata";
const ist = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { ...o, timeZone: IST }).format(new Date(iso));
const lakh = (paise: number) => `₹${(paise / 1e7).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} L`;

export default async function Desk() {
  const me = await requireMe();
  const db = await createClient();
  const { data: own } = await db.from("profiles").select("guide_seen_at").eq("id", me.id).single();
  if (own && !own.guide_seen_at) redirect("/guide"); // first sign-in: show the Member guide once
  const now = new Date().toISOString();

  const [calls, points, leader, tasks, event, announcements, docs, market, snap, tape, weeks, medals] = await Promise.all([
    db.from("challenges").select("id, title, type, closes_at, max_points").lte("opens_at", now).gt("closes_at", now).order("closes_at"),
    db.from("member_points").select("total_points, week_points").eq("user_id", me.id).maybeSingle(),
    db.from("member_points").select("user_id, display_name, week_points").gt("week_points", 0).order("week_points", { ascending: false }).limit(1).maybeSingle(),
    db.from("tasks").select("id, title, due_date, status, project_id, projects(name)").eq("assignee_id", me.id).neq("status", "done").order("due_date", { nullsFirst: false }).limit(5),
    db.from("events").select("id, title, starts_at, location, capacity, rsvps(user_id, status)").gt("ends_at", now).order("starts_at").limit(1).maybeSingle(),
    db.from("messages").select("id, body, created_at, channels!inner(kind)").eq("channels.kind", "announcements").is("parent_id", null).order("created_at", { ascending: false }).limit(3),
    db.from("documents").select("id, title, category, updated_at").eq("status", "published").order("updated_at", { ascending: false }).limit(4),
    getNow(),
    db.from("market_snapshots").select("day, net_worth").eq("user_id", me.id).order("day", { ascending: false }).limit(1).maybeSingle(),
    tapeItems(),
    leagueWeeks(me.id, 2),
    db.from("user_badges").select("badge").eq("user_id", me.id).gt("awarded_at", new Date(Date.parse(now) - 14 * 86_400_000).toISOString()),
  ]);
  const move = weeks.rank && weeks.rankLastWeek ? weeks.rankLastWeek - weeks.rank : 0;
  const fresh = (medals.data ?? []).map((b) => ({ id: `${me.id}:${b.badge}`, badge: b.badge.replace("_", "-"), name: BADGE_LABEL[b.badge as keyof typeof BADGE_LABEL] ?? b.badge }));

  const open = calls.data ?? [];
  const c = open[0];
  const ev = event.data;
  const rsvps = (ev?.rsvps ?? []) as { user_id: string; status: string }[];
  const myRsvp = rsvps.find((r) => r.user_id === me.id)?.status ?? null;
  const full = !!ev?.capacity && rsvps.filter((r) => r.status === "going").length >= ev.capacity;
  const first = me.display_name.split(" ")[0];
  const week = Number(points.data?.week_points ?? 0);
  const lead = leader.data;
  const m = market.now;

  return (
    <div className="flex flex-col gap-12">
      {tape.length > 0 && <div className="-mx-5 -mt-7 md:-mx-10 md:-mt-10 lg:-mx-16"><Tape items={tape} /></div>}

      <MedalNews medals={fresh} />

      <header>
        <p className="label mb-2">{ist(now, { weekday: "long", day: "numeric", month: "long" })}</p>
        <h1 className="text-[2.25rem] leading-[1.05] md:text-[4rem] md:leading-none">{first}, {live(open.length).toLowerCase()}.</h1>
      </header>

      <section aria-label="This week" className="grid gap-8 lg:grid-cols-3">
        {/* the one hero: this week's call, with Paddy on the lever behind it */}
        <div className="chamfer chamfer-lg relative overflow-hidden [--edge:var(--color-line)] [--fill:var(--color-raise)] lg:col-span-2">
          <div className="relative h-48 sm:hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/art/paddy-phone.webp" alt="" className="absolute inset-0 h-full w-full object-cover object-[50%_60%]" />
            <div aria-hidden className="absolute inset-x-0 bottom-0 h-16 bg-linear-to-b from-transparent to-raise" />
          </div>
          <PaddyStage className="hidden sm:block" />
          <div aria-hidden className="absolute inset-0 hidden bg-linear-to-r from-raise from-30% via-raise/55 via-46% to-transparent to-60% sm:block" />
          <div className="relative flex min-h-0 max-w-sm flex-col gap-3.5 p-6 sm:min-h-[340px] sm:p-8">
            <span className="label">{c ? <>This week’s call<span className="sm:hidden"> · closes {ist(c.closes_at, { weekday: "short", day: "numeric", month: "short" })}</span></> : "This week’s call"}</span>
            {c ? (
              <>
                <h2 className="text-[1.625rem] leading-[1.1] sm:text-[2.5rem] sm:leading-[1.05]">{c.title}</h2>
                <p className="hidden text-[0.9375rem] text-muted sm:block">
                  {CHALLENGE_LABEL[c.type as keyof typeof CHALLENGE_LABEL]}. Your best scored attempt counts. Closes <LocalTime iso={c.closes_at} />.
                </p>
                <div className="mt-2.5"><ButtonLink href={`/league/${c.id}`}>Pull the lever · {c.max_points} pts</ButtonLink></div>
              </>
            ) : (
              <>
                <h2 className="text-[1.625rem] leading-[1.1] sm:text-[2.5rem]">No call is live.</h2>
                <p className="text-muted">The next one opens in the Skill League. You’ll get a notification.</p>
                <div className="mt-2.5"><ButtonLink href="/league" variant="secondary">Open the Skill League</ButtonLink></div>
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 border-y border-line lg:flex lg:flex-col lg:justify-between lg:py-2">
          <div className="py-4 pr-3 lg:pt-4">
            <p className="label">Your position</p>
            <p className="mt-2 text-[2.5rem] leading-none lg:mt-3.5 lg:text-8xl"><Flap value={week} /></p>
            <p className="mt-2 hidden text-sm text-muted lg:block">
              {lead && lead.user_id !== me.id ? <>{lead.display_name} leads with {Number(lead.week_points)}. {week ? "One call can close the gap." : "One call puts you on the board."}</>
                : lead ? "You lead the board this week." : "Nobody has scored this week. Be first."}
            </p>
            {move !== 0 && <p className={cx("mt-1 hidden text-sm lg:block", move > 0 ? "text-bone" : "text-muted")}>{move > 0 ? `You climbed ${move} place${move === 1 ? "" : "s"} in the season since last week.` : `You slipped ${-move} place${move === -1 ? "" : "s"} in the season since last week.`}</p>}
          </div>
          <Link href="/market" className="border-l border-line py-4 pl-4 lg:hidden">
            <p className="label">Replay net worth</p>
            <p className="num mt-2 text-[1.75rem] leading-[1.2] font-bold">{snap.data ? lakh(Number(snap.data.net_worth)) : "—"}</p>
          </Link>
          <div className="ledger-total hidden items-baseline justify-between border-t border-line pt-3.5 pb-2.5 lg:flex">
            <span className="label">Season book</span>
            <span className="num text-[1.75rem] font-bold">{Number(points.data?.total_points ?? 0)}</span>
          </div>
          <Link href="/league#leaderboard" className="label hidden py-2 pb-3.5 hover:text-bone lg:block">See the board</Link>
        </div>
      </section>

      {/* the replay, as one strip */}
      <section aria-label="Market replay" className="-mt-4 flex flex-wrap items-center gap-x-8 gap-y-3 border-b border-line py-4">
        <span className="label inline-flex items-center gap-2 text-bone">
          <span aria-hidden className={cx("size-2 rounded-full", m.status === "open" ? "bg-orange" : "bg-muted")} />
          {m.status === "open" ? "The floor is open" : m.status === "paused" ? "The floor is paused" : m.status === "ended" ? "The replay has ended" : m.status === "unstarted" ? "The floor opens soon" : "The floor is closed"}
        </span>
        {m.day >= 1 && <span className="font-display text-xl font-bold">Day {m.status === "open" ? m.day : m.completed}{m.status === "open" && <> · {simTime(m.minute)}</>}</span>}
        <span className="min-w-0 flex-[1_1_18rem] text-sm text-muted">Four trading days a day: bells at 09:00, 12:00, 15:00 and 18:00 IST. ₹10 lakh of play capital.</span>
        <Link href="/market" className="label ml-auto text-bone hover:underline">Open the floor</Link>
      </section>

      <div className="grid gap-x-16 gap-y-12 lg:grid-cols-2">
        <section aria-labelledby="book">
          <SectionTitle id="book" action={<Link href="/projects" className="label hover:text-bone">Projects</Link>}>Your book</SectionTitle>
          {tasks.data?.length ? (
            <ul className="divide-y divide-line border-b border-line">
              {tasks.data.map((t) => (
                <li key={t.id}>
                  <Link href={`/projects/${t.project_id}`} className="flex items-start justify-between gap-4 py-3.5 hover:text-orange">
                    <span>
                      <span className="block">{t.title}</span>
                      <span className="text-sm text-muted">{(t.projects as unknown as { name: string } | null)?.name}</span>
                    </span>
                    <span className="shrink-0 text-right text-sm">
                      <span className="num block">{t.due_date ? fmtDate(t.due_date) : "No date"}</span>
                      <span className="label">{t.status.replace("_", " ")}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="Your book is clear." action={<ButtonLink href="/projects" variant="secondary" small>Find a project</ButtonLink>}>Join a project and its work lands here.</Empty>
          )}
        </section>

        <section aria-labelledby="bell">
          <SectionTitle id="bell" action={<Link href="/events" className="label hover:text-bone">Calendar</Link>}>Next bell</SectionTitle>
          {ev ? (
            <div className="grid grid-cols-[4rem_1fr] gap-4 sm:grid-cols-[5.5rem_1fr] sm:gap-5">
              <div className="self-start border border-ember py-2 text-center sm:py-2.5">
                <div className="label">{ist(ev.starts_at, { weekday: "short" })}</div>
                <div className="num text-[1.75rem] leading-none font-bold sm:text-[2.5rem]">{ist(ev.starts_at, { day: "numeric" })}</div>
                <div className="label">{ist(ev.starts_at, { month: "short" })}</div>
              </div>
              <div className="min-w-0">
                <h3 className="text-lg sm:text-xl">{ev.title}</h3>
                <p className="mt-1.5 mb-3 text-sm text-muted"><LocalTime iso={ev.starts_at} format="time" />{ev.location && <> · {ev.location}</>}</p>
                <RsvpButtons eventId={ev.id} current={myRsvp} full={full} title={ev.title} />
              </div>
            </div>
          ) : (
            <Empty title="No bell on the calendar." plate={null} action={<ButtonLink href="/events" variant="secondary" small>See events</ButtonLink>} />
          )}
        </section>

        <section aria-labelledby="tape-h">
          <SectionTitle id="tape-h" action={<Link href="/community" className="label hover:text-bone">Community</Link>}>The tape</SectionTitle>
          {announcements.data?.length ? (
            <ul className="divide-y divide-line border-b border-line">
              {announcements.data.map((a) => (
                <li key={a.id} className="py-3.5">
                  <p className="label"><LocalTime iso={a.created_at} format="date" /></p>
                  <p className="mt-1 line-clamp-3 text-[0.9375rem] leading-relaxed">{a.body}</p>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="Nothing on the tape yet." plate={null} />
          )}
        </section>

        <section aria-labelledby="reading">
          <SectionTitle id="reading" action={<Link href="/knowledge" className="label hover:text-bone">Knowledge Hub</Link>}>Reading list</SectionTitle>
          {docs.data?.length ? (
            <ul className="divide-y divide-line border-b border-line">
              {docs.data.map((d) => (
                <li key={d.id}>
                  <Link href={`/knowledge/${d.id}`} className="flex items-baseline justify-between gap-4 py-3.5 hover:text-orange">
                    <span className="font-medium">{d.title}</span>
                    <span className="label shrink-0">{d.category}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="The reading list is empty." plate={null} />
          )}
        </section>
      </div>
    </div>
  );
}
