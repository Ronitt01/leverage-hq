import { createAdminClient } from "@/lib/supabase/server";
import { ActionForm } from "@/components/form";
import { Field, Select } from "@/components/ui";
import type { Crowd } from "@/lib/market/club";
import { licenceAction } from "./club-actions";

/** Share of members long (gold) against short (red) in one stock. */
export function CrowdBar({ c, className }: { c: Crowd; className?: string }) {
  const long = Math.round((c.longs / c.members) * 100);
  return (
    <div className={className}>
      <div className="flex h-2 bg-red/80" role="img" aria-label={`${long}% of members long, ${100 - long}% short`}>
        <div className="bg-gold" style={{ width: `${long}%` }} />
      </div>
      <p aria-hidden className="num mt-1.5 flex justify-between text-sm text-muted">
        <span><span className="text-gold">{long}%</span> long</span>
        <span>short <span className="text-bone">{100 - long}%</span></span>
      </p>
    </div>
  );
}

const LABEL = { bot_builder: "Bot builder", fund_manager: "Fund manager" } as const;

/** For admins and trading moderators: who holds a licence, and a form to hand one out. */
export async function LicenceAdmin({ kind, blurb }: { kind: keyof typeof LABEL; blurb: string }) {
  const db = createAdminClient();
  const [held, people] = await Promise.all([
    db.from("market_licences").select("user_id, granted_at").eq("kind", kind).order("granted_at"),
    db.from("profiles").select("id, display_name").eq("status", "active").order("display_name"),
  ]);
  const name = new Map((people.data ?? []).map((p) => [p.id, p.display_name]));
  const holders = (held.data ?? []).filter((h) => name.has(h.user_id));
  return (
    <section aria-labelledby={`${kind}-admin-h`} className="self-start border border-line p-4 md:p-5">
      <h2 id={`${kind}-admin-h`} className="font-display text-lg">{LABEL[kind]} access</h2>
      <p className="mt-1 mb-4 text-sm text-muted">Only admins and trading moderators see this. {blurb}</p>
      {holders.length > 0 && (
        <ul className="mb-4 divide-y divide-line border-y border-line">
          {holders.map((h) => (
            <li key={h.user_id} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0 truncate">{name.get(h.user_id)}</span>
              <ActionForm action={licenceAction} submit="Take back" variant="ghost" small quiet reset={false} confirm={`Take ${LABEL[kind].toLowerCase()} access back from ${name.get(h.user_id)}?`} className="contents">
                <input type="hidden" name="user_id" value={h.user_id} />
                <input type="hidden" name="kind" value={kind} />
                <input type="hidden" name="op" value="revoke" />
              </ActionForm>
            </li>
          ))}
        </ul>
      )}
      <ActionForm action={licenceAction} submit="Grant access" variant="secondary" small>
        <Field label="Member" name={`${kind}-member`}>
          <Select id={`${kind}-member`} name="user_id" required defaultValue="">
            <option value="" disabled>Pick a member</option>
            {(people.data ?? []).filter((p) => !holders.some((h) => h.user_id === p.id)).map((p) => <option key={p.id} value={p.id}>{p.display_name}</option>)}
          </Select>
        </Field>
        <input type="hidden" name="kind" value={kind} />
        <input type="hidden" name="op" value="grant" />
      </ActionForm>
    </section>
  );
}
