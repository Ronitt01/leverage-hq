import { ROLE_LABEL, type Role } from "@/lib/auth";
import { Field, Input, Select } from "@/components/ui";

type Group = { id: string; name: string };

/** Shared fields for creating and editing a member. */
export function MemberFields({ groups, canGrantAdmin, value }: {
  groups: Group[]; canGrantAdmin: boolean;
  value?: { display_name: string; email: string | null; role: Role; groups: string[] };
}) {
  const roles = (Object.keys(ROLE_LABEL) as Role[]).filter((r) => canGrantAdmin || (r !== "super_admin" && r !== "admin") || r === value?.role);
  return (
    <>
      <Field label="Full name" name="display_name">
        <Input name="display_name" defaultValue={value?.display_name} required maxLength={60} autoComplete="off" />
      </Field>
      <Field label="Email for notifications" name="email" hint="Optional. Never used to sign in.">
        <Input name="email" type="email" defaultValue={value?.email ?? ""} autoComplete="off" />
      </Field>
      <Field label="Role" name="role" hint={canGrantAdmin ? undefined : "Only a Super Admin can grant admin roles."}>
        <Select name="role" defaultValue={value?.role ?? "member"}>
          {roles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
        </Select>
      </Field>
      <fieldset className="flex flex-col gap-2">
        <legend className="label mb-2">Groups</legend>
        {groups.length ? (
          <div className="grid gap-2 sm:grid-cols-2">
            {groups.map((g) => (
              <label key={g.id} className="flex min-h-11 items-center gap-3 border border-line px-3">
                <input type="checkbox" name="groups" value={g.id} defaultChecked={value?.groups.includes(g.id)} className="size-4 accent-orange" />
                {g.name}
              </label>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted">No groups yet. Create them under Groups.</p>
        )}
      </fieldset>
    </>
  );
}
