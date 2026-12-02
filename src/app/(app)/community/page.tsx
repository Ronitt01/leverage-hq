import { redirect } from "next/navigation";
import { requireMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Empty } from "@/components/ui";

export default async function CommunityIndex() {
  await requireMe();
  const db = await createClient();
  const { data } = await db.from("channels").select("id").eq("kind", "general").limit(1).maybeSingle();
  if (data) redirect(`/community/${data.id}`);
  return <Empty title="No channels yet">An admin needs to set up the General channel.</Empty>;
}
