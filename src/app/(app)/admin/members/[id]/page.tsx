import Link from "next/link";
import { notFound } from "next/navigation";
import { requireMe, isAdmin, type Role } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/server";
import { Field, Input, Notice, SectionTitle, Tag } from "@/components/ui";
import { ActionForm } from "@/components/form";
import { resetPassword, setMemberStatus, updateMember } from "../../actions";
import { MemberFields } from "../member-fields";
import { PasswordInput } from "../../admin-nav";

export const metadata = { title: "Edit member · Admin" };

export default async function EditMember({ params }: PageProps<"/admin/members/[id]">) {
  const me = await requireMe();
  if (!isAdmin(me)) notFound();
  const { id } = await params;
  const db = createAdminClient(); // admin-only page (checked above)
  const [{ data: m }, { data: groups }] = await Promise.all([
    db.from("profiles").select("id, username, display_name, email, role, status, group_members(group_id)").eq("id", id).maybeSingle(),
    db.from("groups").select("id, name").order("name"),
  ]);
  if (!m) notFound();

  const isSelf = m.id === me.id;
  const lockedAdmin = (m.role === "admin" || m.role === "super_admin") && me.role !== "super_admin";
  const active = m.status === "active";

  return (
    <div className="flex max-w-2xl flex-col gap-12">
      <div>
        <Link href="/admin/members" className="label hover:text-bone">← Members</Link>
        <h2 className="mt-4 text-2xl">{m.display_name}</h2>
        <p className="mt-1 flex items-center gap-3 text-muted"><span className="num">{m.username}</span>{!active && <Tag tone="red">Deactivated</Tag>}</p>
      </div>

      {lockedAdmin ? (
        <Notice tone="info">Only a Super Admin can change another admin’s account.</Notice>
      ) : (
        <>
          <section>
            <SectionTitle>Details, role and groups</SectionTitle>
            <ActionForm action={updateMember} submit="Save changes" reset={false}>
              <input type="hidden" name="id" value={m.id} />
              <MemberFields
                groups={groups ?? []}
                canGrantAdmin={me.role === "super_admin"}
                value={{ display_name: m.display_name, email: m.email, role: m.role as Role, groups: (m.group_members as { group_id: string }[]).map((g) => g.group_id) }}
              />
            </ActionForm>
          </section>

          <section>
            <SectionTitle>Reset password</SectionTitle>
            <ActionForm action={resetPassword} submit="Set new password">
              <input type="hidden" name="id" value={m.id} />
              <Field label="New password" name="password" hint="At least 8 characters. Share it privately."><PasswordInput /></Field>
            </ActionForm>
          </section>

          {!isSelf && (
            <section>
              <SectionTitle>{active ? "Deactivate account" : "Reinstate account"}</SectionTitle>
              <p className="mb-4 text-muted">
                {active
                  ? "Deactivating signs the member out and blocks all access. Their posts and records stay. You can reinstate them later."
                  : "Reinstating lets the member sign in again with their existing password."}
              </p>
              <ActionForm
                action={setMemberStatus}
                submit={active ? "Deactivate" : "Reinstate"}
                variant={active ? "danger" : "primary"}
                confirm={active ? `Deactivate ${m.display_name}? They will be signed out.` : undefined}
              >
                <input type="hidden" name="id" value={m.id} />
                <input type="hidden" name="status" value={active ? "deactivated" : "active"} />
                {active && <Field label="Reason (for the audit log)" name="reason"><Input name="reason" maxLength={200} /></Field>}
              </ActionForm>
            </section>
          )}
        </>
      )}
    </div>
  );
}
