import Link from "next/link";
import { notFound } from "next/navigation";
import { requireMe, isAdmin, ROLE_LABEL, type Role } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/server";
import { ButtonLink, Empty, Input, Tag } from "@/components/ui";
import { RoleSelect } from "./role-select";

export const metadata = { title: "Members · Admin" };

export default async function Members({ searchParams }: PageProps<"/admin/members">) {
  const me = await requireMe();
  if (!isAdmin(me)) notFound();
  const superAdmin = me.role === "super_admin";
  // only a Super Admin can grant admin roles or change an admin; others see those as plain text
  const roles = (Object.keys(ROLE_LABEL) as Role[]).filter((r) => superAdmin || (r !== "super_admin" && r !== "admin"));
  const roleCell = (m: { id: string; display_name: string; role: string }) =>
    roles.includes(m.role as Role)
      ? <RoleSelect key={m.role} id={m.id} name={m.display_name} role={m.role as Role} roles={roles.map((r) => [r, ROLE_LABEL[r]])} />
      : <span className="label">{ROLE_LABEL[m.role as Role]}</span>;
  const { q, show } = await searchParams;
  const db = createAdminClient(); // admin-only page: emails are hidden from members by column grant
  let query = db.from("profiles").select("id, username, display_name, email, role, status, group_members(groups(name))").order("display_name");
  if (show !== "all") query = query.eq("status", "active");
  if (typeof q === "string" && q) query = query.or(`display_name.ilike.%${q.replace(/[%,()]/g, "")}%,username.ilike.%${q.replace(/[%,()]/g, "")}%`);
  const { data: members, error } = await query;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <form className="flex flex-wrap items-end gap-2" role="search">
          <label className="flex flex-col gap-1.5">
            <span className="label">Search members</span>
            <Input name="q" defaultValue={typeof q === "string" ? q : ""} placeholder="Name or member ID" className="w-64" />
          </label>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" name="show" value="all" defaultChecked={show === "all"} className="size-4 accent-orange" /> Include deactivated
          </label>
          <button className="label min-h-11 px-3 text-bone hover:text-orange">Apply</button>
        </form>
        <div className="flex flex-wrap gap-2">
          <ButtonLink href="/admin/members/bulk" variant="secondary">Add many</ButtonLink>
          <ButtonLink href="/admin/members/new">Add member</ButtonLink>
        </div>
      </div>

      {error && <Empty title="Couldn’t load members">{error.message}</Empty>}
      {members && !members.length && <Empty title="No members match">Try a different search, or add a member.</Empty>}
      {!!members?.length && (
        <ul className="divide-y divide-line border-y border-line md:hidden">
          {members.map((m) => (
            <li key={m.id} className="flex flex-col gap-2 py-3">
              <Link href={`/admin/members/${m.id}`} className="flex items-start justify-between gap-3">
                <span className="min-w-0">
                  <span className="block text-bone">{m.display_name}</span>
                  <span className="num block text-sm text-muted">{m.username}</span>
                </span>
                {m.status !== "active" && <Tag tone="red">Deactivated</Tag>}
              </Link>
              {roleCell(m)}
            </li>
          ))}
        </ul>
      )}
      {!!members?.length && (
        <div className="hidden md:block">
          <table className="data-table min-w-[640px]">
            <thead>
              <tr><th>Name</th><th>Member ID</th><th>Role</th><th>Groups</th><th>Email</th><th className="r">Status</th></tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.id} className={m.status !== "active" ? "text-muted" : undefined}>
                  <td><Link href={`/admin/members/${m.id}`} className="text-bone underline-offset-4 hover:text-orange hover:underline">{m.display_name}</Link></td>
                  <td className="num">{m.username}</td>
                  <td>{roleCell(m)}</td>
                  <td className="text-sm">{(m.group_members as unknown as { groups: { name: string } }[]).map((g) => g.groups.name).join(", ") || "—"}</td>
                  <td className="text-sm">{m.email ?? <span className="text-muted">No email</span>}</td>
                  <td className="r">{m.status === "active" ? <Tag>Active</Tag> : <Tag tone="red">Deactivated</Tag>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
