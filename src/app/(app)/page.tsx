import Link from "next/link";
import { redirect } from "next/navigation";
import { requireMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ButtonLink, Empty, Panel, SectionTitle, Tag } from "@/components/ui";
import { fmtDate, CHALLENGE_LABEL } from "@/lib/format";
import { LocalTime } from "@/components/local-time";
import { getNow } from "@/lib/market/data";
import { simTime } from "@/lib/market/clock";
import { inr } from "@/lib/market/format";

export const metadata = { title: "Dashboard" };

export default async function Dashboard() {
  const me = await requireMe();
  const db = await createClient();
  const { data: own } = await db.from("profiles").select("guide_seen_at").eq("id", me.id).single();
  if (own && !own.guide_seen_at) redirect("/guide"); // first sign-in: show the Member guide once
  const now = new Date().toISOString();

  const [challenge, points, tasks, event, announcements, docs, market, snap] = await Promise.all([
    db.from("challenges").select("id, title, type, closes_at, max_points").lte("opens_at", now).gt("closes_at", now).order("closes_at").limit(1).maybeSingle(),
    db.from("member_points").select("total_points, week_points").eq("user_id", me.id).maybeSingle(),
    db.from("tasks").select("id, title, due_date, status, project_id, projects(name)").eq("assignee_id", me.id).neq("status", "done").order("due_date", { nullsFirst: false }).limit(5),
    db.from("events").select("id, title, starts_at, location, rsvps(user_id, status)").gt("ends_at", now).order("starts_at").limit(1).maybeSingle(),
    db.from("messages").select("id, body, created_at, channels!inner(kind)").eq("channels.kind", "announcements").is("parent_id", null).order("created_at", { ascending: false }).limit(3),
    db.from("documents").select("id, title, category, updated_at").eq("status", "published").order("updated_at", { ascending: false }).limit(4),
    getNow(),
    db.from("market_snapshots").select("day, net_worth").eq("user_id", me.id).order("day", { ascending: false }).limit(1).maybeSingle(),
  ]);

  const c = challenge.data;
  const myRsvp = event.data?.rsvps?.find((r: { user_id: string }) => r.user_id === me.id)?.status;
  const first = me.display_name.split(" ")[0];

  return (
    <div className="flex flex-col gap-10">
      <header>
        <p className="label mb-2">{new Intl.DateTimeFormat("en", { weekday: "long", day: "numeric", month: "long" }).format(new Date())}</p>
        <h1 className="text-3xl md:text-[2.5rem]">Good to see you, {first}.</h1>
      </header>

      {/* focal block: this week's challenge + your points */}
      <section aria-labelledby="week" className="grid gap-px border border-line bg-line md:grid-cols-[2fr_1fr]">
        <div className="bg-night p-6 md:p-8">
          <p id="week" className="label mb-3 text-orange">This week in the Skill League</p>
          {c ? (
            <>
              <Tag>{CHALLENGE_LABEL[c.type as keyof typeof CHALLENGE_LABEL]}</Tag>
              <h2 className="mt-3 text-2xl md:text-3xl">{c.title}</h2>
              <p className="mt-2 text-muted">Closes <LocalTime iso={c.closes_at} /> · up to <span className="num text-bone">{c.max_points}</span> points</p>
              <div className="mt-6"><ButtonLink href={`/league/${c.id}`}>Take the challenge</ButtonLink></div>
            </>
          ) : (
            <p className="text-muted">No challenge is open right now. Check the Skill League for what’s next.</p>
          )}
        </div>
        <div className="flex flex-col justify-between gap-6 bg-night p-6 md:p-8">
          <div>
            <p className="label">Your points this week</p>
            <p className="num mt-1 text-6xl font-bold text-orange">{Number(points.data?.week_points ?? 0)}</p>
          </div>
          <div className="flex items-baseline justify-between border-t border-line pt-4">
            <span className="label">Season total</span>
            <span className="num text-2xl font-semibold">{Number(points.data?.total_points ?? 0)}</span>
          </div>
          <Link href="/league#leaderboard" className="label text-bone underline-offset-4 hover:underline">See the leaderboard</Link>
        </div>
      </section>

      <div className="grid gap-10 lg:grid-cols-2">
        <section aria-labelledby="tasks">
          <SectionTitle id="tasks" action={<Link href="/projects" className="label hover:text-bone">All projects</Link>}>My tasks</SectionTitle>
          {tasks.data?.length ? (
            <ul className="divide-y divide-line border-y border-line">
              {tasks.data.map((t) => (
                <li key={t.id}>
                  <Link href={`/projects/${t.project_id}`} className="flex items-start justify-between gap-4 py-3 hover:text-orange">
                    <span>
                      <span className="block">{t.title}</span>
                      <span className="text-sm text-muted">{(t.projects as unknown as { name: string } | null)?.name}</span>
                    </span>
                    <span className="shrink-0 text-right text-sm">
                      <span className="block num">{t.due_date ? fmtDate(t.due_date) : "No date"}</span>
                      <span className="label">{t.status.replace("_", " ")}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="Nothing assigned to you">Tasks assigned to you across all projects show up here.</Empty>
          )}
        </section>

        <section aria-labelledby="next-event">
          <SectionTitle id="next-event" action={<Link href="/events" className="label hover:text-bone">Calendar</Link>}>Next event</SectionTitle>
          {event.data ? (
            <Panel>
              <p className="num text-orange"><LocalTime iso={event.data.starts_at} /></p>
              <h3 className="mt-2 text-xl">{event.data.title}</h3>
              <p className="mt-1 text-muted">{event.data.location}</p>
              <div className="mt-5 flex items-center gap-4">
                <ButtonLink href="/events" variant="secondary" small>{myRsvp ? "Change RSVP" : "RSVP"}</ButtonLink>
                {myRsvp && <span className="label">You: {myRsvp.replace("_", " ")}</span>}
              </div>
            </Panel>
          ) : (
            <Empty title="No upcoming events" />
          )}
        </section>

        <section aria-labelledby="announcements">
          <SectionTitle id="announcements" action={<Link href="/community" className="label hover:text-bone">Community</Link>}>Announcements</SectionTitle>
          {announcements.data?.length ? (
            <ul className="flex flex-col gap-4">
              {announcements.data.map((a) => (
                <li key={a.id} className="border-l-2 border-orange pl-4">
                  <p className="label mb-1"><LocalTime iso={a.created_at} format="date" /></p>
                  <p className="line-clamp-3">{a.body}</p>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="No announcements yet" />
          )}
        </section>

        <section aria-labelledby="resources">
          <SectionTitle id="resources" action={<Link href="/knowledge" className="label hover:text-bone">Knowledge Hub</Link>}>Latest resources</SectionTitle>
          {docs.data?.length ? (
            <ul className="divide-y divide-line border-y border-line">
              {docs.data.map((d) => (
                <li key={d.id}>
                  <Link href={`/knowledge/${d.id}`} className="flex items-baseline justify-between gap-4 py-3 hover:text-orange">
                    <span>{d.title}</span>
                    <span className="label shrink-0">{d.category}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="No resources published yet" />
          )}
        </section>
      </div>

      <section aria-labelledby="trading" className="border-t border-line pt-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 id="trading" className="label">Market replay · private to you</h2>
            <p className="mt-1">
              {market.now.status === "unstarted" ? "The market opens soon. Everyone starts with the same practice money."
                : market.now.status === "open" ? <>Open now: Day {market.now.day}, {simTime(market.now.minute)}.</>
                : market.now.status === "paused" ? "Paused by the admins."
                : market.now.status === "ended" ? "The replay has finished."
                : <>Closed. Day {market.now.completed + 1} opens at 09:00 IST.</>}
              {snap.data && <span className="text-muted"> Your net worth at the last close: <span className="num text-bone">{inr(Number(snap.data.net_worth))}</span>.</span>}
            </p>
          </div>
          <ButtonLink href="/market" variant="secondary" small>Open the market</ButtonLink>
        </div>
      </section>
    </div>
  );
}
