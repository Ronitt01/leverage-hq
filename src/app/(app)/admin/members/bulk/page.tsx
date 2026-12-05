import Link from "next/link";
import { notFound } from "next/navigation";
import { requireMe, isAdmin, ROLE_LABEL, type Role } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { SectionTitle } from "@/components/ui";
import { BulkForm } from "./bulk-form";

export const metadata = { title: "Add many members · Admin" };

export default async function BulkMembers() {
  const me = await requireMe();
  if (!isAdmin(me)) notFound();
  const { data: groups } = await (await createClient()).from("groups").select("id, name").order("name");
  const roles = (Object.keys(ROLE_LABEL) as Role[]).filter((r) => me.role === "super_admin" || (r !== "super_admin" && r !== "admin"));
  return (
    <div className="max-w-3xl">
      <Link href="/admin/members" className="label hover:text-bone">← Members</Link>
      <div className="mt-4"><SectionTitle>Add many members</SectionTitle></div>
      <p className="mb-6 text-muted">
        Paste one person per line. Each gets a member ID made from their name and a random password. You see the passwords once, right after creating, so copy or download them before leaving this page.
      </p>
      <BulkForm groups={groups ?? []} roles={roles.map((r) => [r, ROLE_LABEL[r]])} />
    </div>
  );
}
