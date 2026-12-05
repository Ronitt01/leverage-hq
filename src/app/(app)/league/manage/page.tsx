import Link from "next/link";
import { notFound } from "next/navigation";
import { requireMe, isAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/server";
import { Empty, Field, PageHeader, Panel, SectionTitle, Select, Tag } from "@/components/ui";
import { ActionForm } from "@/components/form";
import { LocalTime } from "@/components/local-time";
import { ChallengeFields } from "@/components/league-challenge-fields";
import { BADGE_LABEL, CHALLENGE_LABEL } from "@/lib/format";
import { awardBadge, createChallenge, removeBadge } from "../actions";

export const metadata = { title: "Manage Skill League" };

export default async function ManageLeaguePage() {
  const me = await requireMe();
  if (!isAdmin(me)) notFound();
  const db = createAdminClient(); // page is admin-only (checked above)
  const [challenges, pending, people, badges] = await Promise.all([
    db.from("challenges").select("id, title, type, opens_at, closes_at, max_points").order("closes_at", { ascending: false }),
    db.from("submissions").select("challenge_id").eq("status", "submitted"),
    db.from("profiles").select("id, display_name").eq("status", "active").order("display_name"),
    db.from("user_badges").select("user_id, badge, awarded_at, user:profiles!user_id(display_name)").order("awarded_at", { ascending: false }),
  ]);
  if (challenges.error) throw new Error("Could not load challenges.");

  const waiting = (id: string) => (pending.data ?? []).filter((s) => s.challenge_id === id).length;
  const now = new Date().getTime();

  return (
    <div className="flex flex-col gap-12">
      <div>
        <Link href="/league" className="label hover:text-bone">← Skill League</Link>
        <div className="mt-4"><PageHeader eyebrow="Admin" title="Manage the Skill League" /></div>
      </div>

      <section aria-labelledby="all">
        <SectionTitle id="all">All challenges</SectionTitle>
        {challenges.data?.length ? (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead><tr><th scope="col">Challenge</th><th scope="col">Window</th><th scope="col" className="r">To score</th></tr></thead>
              <tbody>
                {challenges.data.map((c) => {
                  const n = waiting(c.id);
                  const state = Date.parse(c.opens_at) > now ? "Upcoming" : Date.parse(c.closes_at) <= now ? "Closed" : "Open";
                  return (
                    <tr key={c.id}>
                      <td>
                        <Link href={`/league/${c.id}/manage`} className="hover:text-orange">{c.title}</Link>
                        <span className="label block">{CHALLENGE_LABEL[c.type as keyof typeof CHALLENGE_LABEL]} · {state}</span>
                      </td>
                      <td className="text-sm text-muted"><LocalTime iso={c.opens_at} format="date" /> – <LocalTime iso={c.closes_at} /></td>
                      <td className="r">{n ? <Tag tone="orange">{n}</Tag> : <span className="num text-muted">0</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <Empty title="No challenges yet">Create the first one below.</Empty>}
      </section>

      <div className="grid gap-10 lg:grid-cols-[1.4fr_1fr]">
        <section aria-labelledby="new">
          <SectionTitle id="new">New challenge</SectionTitle>
          <Panel as="div">
            <ActionForm action={createChallenge} submit="Create and notify members">
              <ChallengeFields />
              <p className="text-sm text-muted">Every active member is notified. You’ll add questions on the next screen; a challenge without questions takes a written response.</p>
            </ActionForm>
          </Panel>
        </section>

        <section aria-labelledby="award">
          <SectionTitle id="award">Strike a medal</SectionTitle>
          <Panel as="div">
            <ActionForm action={awardBadge} submit="Award badge">
              <Field label="Member" name="user_id">
                <Select name="user_id" required defaultValue="">
                  <option value="" disabled>Choose a member</option>
                  {(people.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.display_name}</option>)}
                </Select>
              </Field>
              <Field label="Badge" name="badge">
                <Select name="badge" required>
                  {Object.entries(BADGE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </Select>
              </Field>
            </ActionForm>
          </Panel>
          <h3 className="label mb-2 mt-6">Awarded</h3>
          {badges.data?.length ? (
            <ul className="divide-y divide-line border-y border-line">
              {badges.data.map((b) => (
                <li key={`${b.user_id}-${b.badge}`} className="flex items-center justify-between gap-4 py-2">
                  <span>
                    {(b.user as unknown as { display_name: string } | null)?.display_name}
                    <span className="block text-sm text-muted">{BADGE_LABEL[b.badge as keyof typeof BADGE_LABEL]}</span>
                  </span>
                  <ActionForm action={removeBadge.bind(null, b.user_id, b.badge)} submit="Remove" variant="ghost" small confirm="Remove this badge?" className="flex items-center" quiet />
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted">No badges awarded yet.</p>}
        </section>
      </div>
    </div>
  );
}
