import { getMe, isAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

// leading = + - @ would be run as formulas by Excel/Sheets
const cell = (v: unknown) => {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

export async function GET(_: Request, ctx: RouteContext<"/api/events/[id]/attendees">) {
  const me = await getMe();
  if (!me) return new Response("Sign in first.", { status: 401 });
  if (!isAdmin(me)) return new Response("Admins only.", { status: 403 });
  const { id } = await ctx.params;
  const db = await createClient();
  const { data: ev } = await db.from("events").select("title").eq("id", id).maybeSingle();
  if (!ev) return new Response("Event not found.", { status: 404 });
  const { data, error } = await db.from("rsvps").select("status, updated_at, profiles(display_name, username)").eq("event_id", id).order("status");
  if (error) return new Response(error.message, { status: 500 });

  const rows = [["Name", "Member ID", "RSVP", "Updated (UTC)"]];
  for (const r of data) {
    const p = r.profiles as unknown as { display_name: string; username: string } | null;
    rows.push([p?.display_name ?? "", p?.username ?? "", r.status, r.updated_at]);
  }
  const csv = rows.map((r) => r.map(cell).join(",")).join("\r\n");
  const slug = ev.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "event";
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${slug}-attendees.csv"`,
      "cache-control": "no-store",
    },
  });
}
