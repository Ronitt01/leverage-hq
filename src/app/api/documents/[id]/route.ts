import { NextResponse, type NextRequest } from "next/server";
import { createClient, createAdminClient } from "@/lib/supabase/server";

// Download: RLS decides whether the member may see the document; only then sign a 60-second URL.
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/documents/[id]">) {
  const { id } = await ctx.params;
  const db = await createClient();
  const { data: doc } = await db.from("documents").select("storage_path, file_name").eq("id", id).maybeSingle();
  if (!doc?.storage_path) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const { data, error } = await createAdminClient().storage.from("documents")
    .createSignedUrl(doc.storage_path, 60, { download: doc.file_name ?? true });
  if (error || !data) return NextResponse.json({ error: "Could not prepare the download." }, { status: 500 });
  return NextResponse.redirect(data.signedUrl);
}
