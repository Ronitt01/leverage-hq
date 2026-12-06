import type { Metadata } from "next";
import Link from "next/link";
import { ROLE_LABEL, requireMe } from "@/lib/auth";
import { BADGE_LABEL, fmtNum } from "@/lib/format";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { ActionForm } from "@/components/form";
import { LocalTime } from "@/components/local-time";
import { PhotoForm } from "./photo-form";
import { CardActions } from "./card-actions";
import { Strike } from "@/components/medal-moments";
import { leagueWeeks } from "@/lib/league-weeks";
import { changePassword, updateProfile } from "./actions";
import { ButtonLink, CardScene, Empty, Field, Input, Medal, SectionTitle, Textarea } from "@/components/ui";

export const metadata: Metadata = { title: "Your card" };

const MONTH = new Intl.DateTimeFormat("en-IN", { month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

export default async function ProfilePage() {
  const me = await requireMe();
  const db = await createClient();
  const admin = createAdminClient(); // photo_path isn't granted to members; the photo bucket is private
  const [{ data: groups }, { data: badges }, { data: own }, { data: pts }, { data: snap }, { data: record }, weeks] = await Promise.all([
    db.from("group_members").select("groups(id, name)").eq("user_id", me.id),
    db.from("user_badges").select("badge, awarded_at").eq("user_id", me.id).order("awarded_at"),
    admin.from("profiles").select("photo_path, created_at").eq("id", me.id).single(),
    db.from("member_points").select("total_points, week_points").eq("user_id", me.id).maybeSingle(),
    db.from("market_snapshots").select("net_worth").eq("user_id", me.id).order("day", { ascending: false }).limit(1).maybeSingle(),
    db.from("submissions").select("id, final_score, submitted_at, challenges(id, title, max_points)").eq("user_id", me.id).eq("status", "scored").order("submitted_at", { ascending: false }).limit(6),
    leagueWeeks(me.id),
  ]);
  // your number is your place in the join order
  const { count: before } = await admin.from("profiles").select("id", { count: "exact", head: true }).lt("created_at", own?.created_at ?? new Date().toISOString());
  const no = String((before ?? 0) + 1).padStart(3, "0");
  const groupNames = (groups ?? []).flatMap((g) => [g.groups ?? []].flat().map((x: { name: string }) => x.name)).sort();
  const earned = new Set((badges ?? []).map((b) => b.badge as string));
  const role = ROLE_LABEL[me.role];
  const since = own?.created_at ? MONTH.format(new Date(own.created_at)) : "";
  const worth = snap ? `₹${fmtNum(Number(snap.net_worth) / 1e7, 2)} L` : "–"; // stored in paise

  return (
    <div className="flex flex-col gap-20">
      <div className="grid items-start gap-12 lg:grid-cols-[400px_minmax(0,1fr)] lg:gap-20">
        <div className="mx-auto w-full max-w-[400px]">
          <div role="img" aria-label={`Leverage member card for ${me.display_name}, ${role}, member ${no}`}
            className="chamfer chamfer-lg relative aspect-[2/3] w-full [--edge:var(--color-line-strong)] [--fill:#110e0c]">
            <CardScene />
            <div aria-hidden className="absolute inset-x-0 bottom-0 h-1/2 bg-linear-to-t from-[#110e0c]/90 to-transparent" />
            <div aria-hidden className="absolute inset-x-7 top-7 flex items-start justify-between font-display">
              <span className="-rotate-4 bg-orange py-1.5 pr-2 pl-3 text-[0.8125rem] font-bold tracking-[0.28em]">LEVERAGE</span>
              <span className="text-xs font-semibold tracking-[0.08em]">Nº {no}</span>
            </div>
            <div aria-hidden className="absolute inset-x-7 bottom-7 font-display">
              <p className="text-xs font-semibold uppercase tracking-[0.08em] text-gold">{role}</p>
              <p className="mt-2 truncate text-[2.5rem] font-bold leading-none sm:text-5xl">{me.display_name}</p>
              <div className="mt-5 flex justify-between border-t border-line-strong pt-3.5 text-[0.6875rem] font-semibold uppercase tracking-[0.08em] text-ember-text">
                <span>Member since {since}</span><span>{earned.size} medal{earned.size === 1 ? "" : "s"}</span>
              </div>
            </div>
          </div>
          <CardActions name={me.display_name} no={no} role={role} since={since} medals={earned.size} />
        </div>

        <div className="flex flex-col gap-12">
          <header>
            <p className="label">Your card</p>
            <h1 className="mt-2 text-[2.5rem] leading-none md:text-[4rem]">{me.display_name}</h1>
            <p className="mt-3.5 text-muted">{[role, groupNames.join(", ")].filter(Boolean).join(" · ")}</p>
          </header>

          <section aria-label="Season" className="ledger-total grid grid-cols-3 border-t border-line">
            {[
              ["Season points", fmtNum(Number(pts?.total_points ?? 0))],
              ["Best week", weeks.best ? fmtNum(weeks.best) : "–"],
              ["Replay net worth", worth],
            ].map(([k, v], i) => (
              <div key={k} className={i ? "border-l border-line px-3 py-4.5 md:px-6" : "py-4.5 pr-3 md:pr-6"}>
                <p className="label text-[0.6875rem] md:text-xs">{k}</p>
                <p className="num mt-2 text-xl font-bold md:text-[1.75rem]">{v}</p>
              </div>
            ))}
          </section>

          <Weeks weeks={weeks.last} rank={weeks.rank} before={weeks.rankLastWeek} />

          <section aria-labelledby="mint-h">
            <SectionTitle id="mint-h" action={<Link href="/league#badges" className="label hover:text-bone">How they’re struck</Link>}>The mint</SectionTitle>
            <ul className="mt-6 grid grid-cols-2 gap-y-8 sm:grid-cols-4">
              {(Object.keys(BADGE_LABEL) as (keyof typeof BADGE_LABEL)[]).map((b) => (
                <li key={b} className="flex justify-center sm:justify-start">
                  {earned.has(b)
                    ? <Strike id={`${me.id}:${b}`}><Medal badge={b.replace("_", "-")} name={BADGE_LABEL[b]} earned hint="Struck" /></Strike>
                    : <Medal badge={b.replace("_", "-")} name={BADGE_LABEL[b]} hint="Not struck yet" />}
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="record-h">
            <SectionTitle id="record-h">Track record</SectionTitle>
            {record?.length ? (
              <ul className="border-t border-line">
                {record.map((r) => {
                  const c = [r.challenges].flat()[0] as { id: string; title: string; max_points: number } | undefined;
                  return (
                    <li key={r.id} className="grid grid-cols-[1fr_auto] gap-x-6 border-b border-line py-4">
                      <Link href={c ? `/league/${c.id}` : "/league"} className="font-bold hover:text-orange">{c?.title ?? "A call"}</Link>
                      <span className="num text-right font-bold">{fmtNum(Number(r.final_score))}<span className="text-muted"> / {c?.max_points ?? "–"}</span></span>
                      <span className="text-sm text-muted">Scored · <LocalTime iso={r.submitted_at} /></span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Empty title="No record yet." action={<ButtonLink href="/league" small>Open the Skill League</ButtonLink>}>One scored call starts it.</Empty>
            )}
          </section>
        </div>
      </div>

      <div className="grid gap-16 lg:grid-cols-2">
        <section aria-labelledby="details-h">
          <SectionTitle id="details-h">Details</SectionTitle>
          <ActionForm action={updateProfile} submit="Save profile" reset={false} className="flex max-w-xl flex-col gap-4">
            <Field label="Display name" name="display_name">
              <Input id="display_name" name="display_name" required maxLength={60} defaultValue={me.display_name} autoComplete="name" />
            </Field>
            <Field label="Bio" name="bio" hint="Up to 500 characters. Visible to members.">
              <Textarea id="bio" name="bio" rows={4} maxLength={500} defaultValue={me.bio ?? ""} />
            </Field>
          </ActionForm>
          <div className="mt-10"><PhotoForm hasPhoto={!!own?.photo_path} /></div>
        </section>

        <section aria-labelledby="password-h">
          <SectionTitle id="password-h">Password</SectionTitle>
          <ActionForm action={changePassword} submit="Change password" className="flex max-w-xl flex-col gap-4">
            <input type="text" name="username" value={me.username} autoComplete="username" readOnly hidden />
            <Field label="Current password" name="current">
              <Input id="current" name="current" type="password" required autoComplete="current-password" />
            </Field>
            <Field label="New password" name="password" hint="At least 8 characters.">
              <Input id="password" name="password" type="password" required minLength={8} maxLength={72} autoComplete="new-password" />
            </Field>
            <Field label="Confirm new password" name="confirm">
              <Input id="confirm" name="confirm" type="password" required minLength={8} maxLength={72} autoComplete="new-password" />
            </Field>
          </ActionForm>
        </section>
      </div>
    </div>
  );
}

const WEEK = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

/** The last eight weeks of Skill League points as bars, this week last, with the season rank move. */
function Weeks({ weeks, rank, before }: { weeks: { week: number; pts: number }[]; rank: number | null; before: number | null }) {
  const top = Math.max(1, ...weeks.map((w) => w.pts));
  const move = rank && before ? before - rank : 0;
  return (
    <section aria-labelledby="weeks-h">
      <SectionTitle id="weeks-h" action={rank ? <span className="label">{move > 0 ? `Up ${move} since last week` : move < 0 ? `Down ${-move} since last week` : before ? "Holding your place" : "New on the board"}</span> : undefined}>
        Your weeks
      </SectionTitle>
      <ol className="grid grid-cols-8 items-end gap-1.5 sm:gap-3" aria-label="Points per week, oldest first">
        {weeks.map((w, i) => {
          const last = i === weeks.length - 1;
          return (
            <li key={w.week} className="flex flex-col items-center gap-1.5">
              <span className="num text-xs text-muted">{w.pts ? fmtNum(w.pts) : ""}</span>
              <span aria-hidden className={last ? "w-full bg-orange" : w.pts ? "w-full bg-ember" : "w-full bg-line"} style={{ height: `${Math.max(2, (w.pts / top) * 96)}px` }} />
              <span className="label text-[0.625rem] whitespace-nowrap">{last ? "Now" : WEEK.format(w.week)}</span>
              <span className="sr-only">{last ? "This week" : `Week of ${WEEK.format(w.week)}`}: {w.pts} points</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
