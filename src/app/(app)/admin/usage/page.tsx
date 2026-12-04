import Link from "next/link";
import { notFound } from "next/navigation";
import { requireMe, isAdmin, ROLE_LABEL, type Role } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Empty } from "@/components/ui";
import { LocalTime } from "@/components/local-time";

export const metadata = { title: "Usage · Admin" };

type Summary = { user_id: string; today: number; week: number; month: number; total: number; last_seen: string };
const NONE: Omit<Summary, "user_id" | "last_seen"> = { today: 0, week: 0, month: 0, total: 0 };

/** 0 → "—", 45 → "<1m", 750 → "12m", 11100 → "3h 05m" */
function duration(s: number) {
  if (!s) return "—";
  if (s < 60) return "<1m";
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}m`;
}

export default async function Usage() {
  if (!isAdmin(await requireMe())) notFound();
  const db = await createClient();
  const [members, activity] = await Promise.all([
    db.from("profiles").select("id, display_name, username, role").eq("status", "active").order("display_name"),
    db.from("member_activity_summary").select("user_id, today, week, month, total, last_seen"),
  ]);
  const error = members.error ?? activity.error;
  if (error) return <Empty title="Couldn’t load usage">{error.message}</Empty>;

  const byUser = new Map((activity.data as Summary[]).map((a) => [a.user_id, a]));
  const rows = (members.data ?? [])
    .map((m) => ({ ...m, ...NONE, last_seen: null as string | null, ...byUser.get(m.id) }))
    .sort((a, b) => b.week - a.week || a.display_name.localeCompare(b.display_name));
  const weekTotal = rows.reduce((t, r) => t + r.week, 0);
  const activeThisWeek = rows.filter((r) => r.week > 0).length;
  const top = rows[0]?.week ? rows[0] : null;

  if (!activity.data?.length) {
    return <Empty title="No usage recorded yet">Time is counted while a member has the app open and in use. It shows here within a minute or two.</Empty>;
  }

  const stats = [
    { label: "Club time, last 7 days", value: duration(weekTotal), note: `${duration(rows.reduce((t, r) => t + r.today, 0))} today` },
    { label: "Active members, last 7 days", value: `${activeThisWeek}/${rows.length}`, note: `${rows.length - activeThisWeek} haven’t opened the app` },
    { label: "Most active, last 7 days", value: top ? duration(top.week) : "—", note: top?.display_name ?? "Nobody yet" },
  ];

  return (
    <div className="flex flex-col gap-8">
      <ul className="grid gap-px border border-line bg-line sm:grid-cols-3">
        {stats.map((s) => (
          <li key={s.label} className="bg-night p-5">
            <p className="label">{s.label}</p>
            <p className="num mt-2 text-4xl font-bold">{s.value}</p>
            <p className="mt-2 truncate text-sm text-muted">{s.note}</p>
          </li>
        ))}
      </ul>

      <p className="text-sm text-muted">
        Active time only: the app must be open in front and used within the last 5 minutes. Days run on UTC. Only admins see this page.
      </p>

      <ul className="divide-y divide-line border-y border-line md:hidden">
        {rows.map((r) => (
          <li key={r.id}>
            <Link href={`/admin/members/${r.id}`} className="flex items-start justify-between gap-3 py-3">
              <span className="min-w-0">
                <span className="block truncate text-bone">{r.display_name}</span>
                <span className="block text-sm text-muted">
                  {r.last_seen ? <>Last active <LocalTime iso={r.last_seen} format="relative" /></> : "Never opened"}
                </span>
              </span>
              <span className="shrink-0 text-right">
                <span className="num block text-bone">{duration(r.week)}</span>
                <span className="label block">7 days</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>

      <div className="hidden md:block">
        <table className="data-table min-w-[720px]">
          <thead>
            <tr><th>Member</th><th>Role</th><th className="r">Today</th><th className="r">7 days</th><th className="r">30 days</th><th className="r">All time</th><th className="r">Last active</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={r.total ? undefined : "text-muted"}>
                <td>
                  <Link href={`/admin/members/${r.id}`} className="text-bone underline-offset-4 hover:text-orange hover:underline">{r.display_name}</Link>
                  <span className="num block text-xs text-muted">{r.username}</span>
                </td>
                <td>{ROLE_LABEL[r.role as Role]}</td>
                <td className="r num">{duration(r.today)}</td>
                <td className="r num text-bone">{duration(r.week)}</td>
                <td className="r num">{duration(r.month)}</td>
                <td className="r num">{duration(r.total)}</td>
                <td className="r text-sm">{r.last_seen ? <LocalTime iso={r.last_seen} format="relative" /> : "Never"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
