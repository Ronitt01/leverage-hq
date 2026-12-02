import { notFound } from "next/navigation";
import { requireMe, isAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Empty } from "@/components/ui";
import { LocalTime } from "@/components/local-time";

export const metadata = { title: "Audit log · Admin" };

export default async function Audit() {
  if (!isAdmin(await requireMe())) notFound();
  const { data, error } = await (await createClient())
    .from("audit_logs")
    .select("id, action, target_type, target_id, reason, metadata, created_at, profiles(display_name)")
    .order("created_at", { ascending: false })
    .limit(200);

  if (error) return <Empty title="Couldn’t load the audit log">{error.message}</Empty>;
  if (!data.length) return <Empty title="Nothing logged yet">Admin, scoring and trading actions are recorded here.</Empty>;

  return (
    <>
      <p className="mb-4 text-sm text-muted">The latest 200 entries. Entries can’t be edited or deleted from the app.</p>
      <ol className="divide-y divide-line border-y border-line">
        {data.map((r) => (
          <li key={r.id} className="grid gap-1 py-3 md:grid-cols-[11rem_1fr] md:gap-6">
            <LocalTime iso={r.created_at} className="num text-sm text-muted" />
            <div className="min-w-0">
              <p>
                <span className="text-bone">{(r.profiles as unknown as { display_name: string } | null)?.display_name ?? "System"}</span>{" "}
                <span className="font-display font-semibold uppercase tracking-[0.06em] text-orange">{r.action}</span>
                {r.target_type && <span className="text-muted"> · {r.target_type}</span>}
              </p>
              {r.reason && <p className="text-sm">Reason: {r.reason}</p>}
              {r.metadata && Object.keys(r.metadata).length > 0 && (
                <p className="num break-all text-xs text-muted">{JSON.stringify(r.metadata)}</p>
              )}
            </div>
          </li>
        ))}
      </ol>
    </>
  );
}
