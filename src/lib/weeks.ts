// Skill League points per week, rebuilt from scored submissions. Pure, so it can be checked:
// node src/lib/weeks.check.ts. Same rules as the member_points view: the best attempt per call counts,
// in the week it was submitted; weeks start Monday 00:00 UTC like date_trunc('week', …) on the database.

export type Scored = { user_id: string; challenge_id: string; submitted_at: string; pts: number };

const DAY = 86_400_000;
export const weekStart = (t: number) => {
  const d = new Date(t);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - ((d.getUTCDay() + 6) % 7) * DAY;
};

/** user → week start → points. */
export function weekly(rows: Scored[]) {
  const best = new Map<string, Scored>();
  for (const r of rows) {
    const k = `${r.user_id}:${r.challenge_id}`, b = best.get(k);
    if (!b || r.pts > b.pts || (r.pts === b.pts && r.submitted_at < b.submitted_at)) best.set(k, r);
  }
  const out = new Map<string, Map<number, number>>();
  for (const r of best.values()) {
    const w = weekStart(Date.parse(r.submitted_at)), m = out.get(r.user_id) ?? new Map<number, number>();
    m.set(w, (m.get(w) ?? 0) + r.pts);
    out.set(r.user_id, m);
  }
  return out;
}

/** Season rank by points scored before `upTo` (a week start, exclusive); null when the member has none. */
export function rankBefore(weeks: Map<string, Map<number, number>>, userId: string, upTo = Infinity) {
  const total = (m?: Map<number, number>) => [...(m ?? [])].reduce((s, [w, p]) => (w < upTo ? s + p : s), 0);
  const mine = total(weeks.get(userId));
  if (mine <= 0) return null;
  return 1 + [...weeks.values()].filter((m) => total(m) > mine).length;
}

/** The member's last `n` weeks (oldest first, empty weeks as 0), best week, and season rank now vs a week ago. */
export function history(weeks: Map<string, Map<number, number>>, userId: string, now: number, n = 8) {
  const thisWeek = weekStart(now);
  const mine = weeks.get(userId) ?? new Map<number, number>();
  const last = Array.from({ length: n }, (_, i) => thisWeek - (n - 1 - i) * 7 * DAY).map((w) => ({ week: w, pts: mine.get(w) ?? 0 }));
  const best = [...mine.values()].reduce((a, b) => Math.max(a, b), 0);
  return { last, best, rank: rankBefore(weeks, userId), rankLastWeek: rankBefore(weeks, userId, thisWeek) };
}
