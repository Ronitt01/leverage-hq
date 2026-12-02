import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Marks the notification read, then follows its in-app link (relative paths only: no open redirect).
export async function GET(req: NextRequest, { params }: RouteContext<"/notifications/[id]/open">) {
  const { id } = await params;
  const db = await createClient(); // RLS: only the owner can see/update it
  const { data } = await db.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", id).select("link").maybeSingle();
  // browsers treat "/\host" like "//host", so reject both
  const link = data?.link && /^\/(?![/\\])/.test(data.link) ? data.link : "/notifications";
  return NextResponse.redirect(new URL(link, req.url));
}
