import "server-only";
import { createAdminClient } from "@/lib/supabase/server";
import { history, weekly } from "./weeks";

/** A member's weekly Skill League history. Reads every scored submission (service role) to rank against
 *  the club; only totals leave this function. shortcut: reads all rows each time, fine at club size; add a weekly table past ~50k submissions. */
export async function leagueWeeks(userId: string, n = 8) {
  const db = createAdminClient();
  const [subs, ppl] = await Promise.all([
    db.from("submissions").select("user_id, challenge_id, submitted_at, final_score, score_adjustments(delta)").eq("status", "scored"),
    db.from("profiles").select("id").eq("status", "active"),
  ]);
  const active = new Set((ppl.data ?? []).map((p) => p.id));
  const rows = (subs.data ?? []).filter((s) => active.has(s.user_id)).map((s) => ({
    user_id: s.user_id, challenge_id: s.challenge_id, submitted_at: s.submitted_at,
    pts: Number(s.final_score ?? 0) + ((s.score_adjustments ?? []) as { delta: number }[]).reduce((t, a) => t + Number(a.delta), 0),
  }));
  return history(weekly(rows), userId, Date.now(), n);
}
