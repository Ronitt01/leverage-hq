import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getNow } from "@/lib/market/data";
import { simTime } from "@/lib/market/clock";
import { SectionTitle } from "@/components/ui";
import { LocalTime } from "@/components/local-time";

export const metadata = { title: "Admin" };

export default async function AdminOverview() {
  const db = await createClient();
  const [members, deactivated, groups, review, unscored, market, recent] = await Promise.all([
    db.from("profiles").select("id", { count: "exact", head: true }).eq("status", "active"),
    db.from("profiles").select("id", { count: "exact", head: true }).eq("status", "deactivated"),
    db.from("groups").select("id", { count: "exact", head: true }),
    db.from("documents").select("id", { count: "exact", head: true }).eq("status", "review"),
    db.from("submissions").select("id", { count: "exact", head: true }).eq("status", "submitted"),
    getNow(),
    db.from("audit_logs").select("id, action, created_at, profiles(display_name)").order("created_at", { ascending: false }).limit(6),
  ]);

  const stats = [
    { label: "Active members", value: members.count ?? 0, href: "/admin/members", note: `${deactivated.count ?? 0} deactivated` },
    { label: "Groups", value: groups.count ?? 0, href: "/admin/groups", note: "Each has a private channel" },
    { label: "Documents awaiting review", value: review.count ?? 0, href: "/knowledge?status=review", note: "Publish or return to draft", attention: (review.count ?? 0) > 0 },
    { label: "Submissions to score", value: unscored.count ?? 0, href: "/league/manage", note: "Long-form Skill League answers", attention: (unscored.count ?? 0) > 0 },
  ];

  return (
    <div className="flex flex-col gap-10">
      <ul className="grid gap-px border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((s) => (
          <li key={s.label} className="bg-night">
            <Link href={s.href} className="block p-5 hover:bg-raise">
              <p className="label">{s.label}</p>
              <p className={`num mt-2 text-5xl font-bold ${s.attention ? "text-orange" : ""}`}>{s.value}</p>
              <p className="mt-2 text-sm text-muted">{s.note}</p>
            </Link>
          </li>
        ))}
      </ul>

      <div className="grid gap-10 lg:grid-cols-2">
        <section>
          <SectionTitle>Market replay</SectionTitle>
          <p>
            {market.now.status === "unstarted" ? "Not started yet. Members see a notice until you start it."
              : market.now.status === "paused" ? <>Paused after Day {market.now.day}.</>
              : market.now.status === "open" ? <>Open: Day {market.now.day}, {simTime(market.now.minute)}.</>
              : market.now.status === "ended" ? "Finished: every loaded day has been played."
              : <>Closed after Day {market.now.completed}. Reopens at 09:00 IST.</>}
          </p>
          <Link href="/admin/market" className="label mt-3 inline-block text-bone hover:text-orange">Market controls</Link>
        </section>
        <section>
          <SectionTitle action={<Link href="/admin/audit" className="label hover:text-bone">Full log</Link>}>Recent admin activity</SectionTitle>
          <ul className="divide-y divide-line border-y border-line text-sm">
            {(recent.data ?? []).map((r) => (
              <li key={r.id} className="flex justify-between gap-4 py-2.5">
                <span><span className="text-bone">{(r.profiles as unknown as { display_name: string } | null)?.display_name ?? "System"}</span> <span className="text-muted">{r.action}</span></span>
                <LocalTime iso={r.created_at} format="relative" className="shrink-0 text-muted" />
              </li>
            ))}
            {!recent.data?.length && <li className="py-3 text-muted">No admin actions recorded yet.</li>}
          </ul>
        </section>
      </div>
    </div>
  );
}
