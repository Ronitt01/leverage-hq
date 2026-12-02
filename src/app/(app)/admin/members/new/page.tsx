import Link from "next/link";
import { notFound } from "next/navigation";
import { requireMe, isAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Field, Input, SectionTitle } from "@/components/ui";
import { ActionForm } from "@/components/form";
import { createMember } from "../../actions";
import { MemberFields } from "../member-fields";
import { PasswordInput } from "../../admin-nav";

export const metadata = { title: "Add member · Admin" };

export default async function NewMember() {
  const me = await requireMe();
  if (!isAdmin(me)) notFound();
  const { data: groups } = await (await createClient()).from("groups").select("id, name").order("name");
  return (
    <div className="max-w-2xl">
      <Link href="/admin/members" className="label hover:text-bone">← Members</Link>
      <div className="mt-4"><SectionTitle>Add a member</SectionTitle></div>
      <p className="mb-6 text-muted">Members sign in with the member ID and password you set here. Share the password with them privately; they can change it from their profile.</p>
      <ActionForm action={createMember} submit="Create account">
        <Field label="Member ID" name="username" hint="3–32 lowercase letters, numbers, dots, dashes or underscores. Can’t be changed later.">
          <Input name="username" required pattern="[a-z0-9_.\-]{3,32}" autoCapitalize="none" spellCheck={false} autoComplete="off" />
        </Field>
        <Field label="Initial password" name="password" hint="At least 8 characters.">
          <PasswordInput />
        </Field>
        <MemberFields groups={groups ?? []} canGrantAdmin={me.role === "super_admin"} />
      </ActionForm>
    </div>
  );
}
