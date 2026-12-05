import { requireMe, isAdmin, ROLE_LABEL } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { UsageTracker } from "@/components/usage-tracker";
import { PaddyGuide } from "@/components/paddy-guide";
import { Shell } from "./shell";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const me = await requireMe();
  const supabase = await createClient();
  const { count } = await supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null);
  const showAdmin = isAdmin(me);
  return (
    <Shell me={{ id: me.id, name: me.display_name, role: ROLE_LABEL[me.role] }} unread={count ?? 0} showAdmin={showAdmin}>
      <UsageTracker />
      {children}
      <PaddyGuide />
    </Shell>
  );
}
