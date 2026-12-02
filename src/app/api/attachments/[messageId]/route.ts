import { NextResponse } from "next/server";
import { createClient, createAdminClient } from "@/lib/supabase/server";

// RLS on messages decides who may read; only then is a 60-second signed URL issued.
export async function GET(_req: Request, { params }: RouteContext<"/api/attachments/[messageId]">) {
  const { messageId } = await params;
  const db = await createClient();
  const { data } = await db.from("messages").select("attachment_path, attachment_name").eq("id", messageId).maybeSingle();
  if (!data?.attachment_path) return new NextResponse("Not found", { status: 404 });

  const { data: signed, error } = await createAdminClient()
    .storage.from("attachments")
    .createSignedUrl(data.attachment_path, 60, { download: data.attachment_name ?? true });
  if (error || !signed) return new NextResponse("File unavailable", { status: 502 });
  return NextResponse.redirect(signed.signedUrl);
}
