import { notFound } from "next/navigation";
import { requireMe, isAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Empty, Field, Input, Select, SectionTitle, Textarea } from "@/components/ui";
import { ActionForm } from "@/components/form";
import { deleteGroup, saveGroup, setGroupMembers } from "../actions";

export const metadata = { title: "Groups · Admin" };

type Person = { id: string; display_name: string; username: string };

function GroupFields({ people, value }: { people: Person[]; value?: { id: string; name: string; description: string; lead_id: string | null } }) {
  const p = value?.id ?? "new";
  return (
    <>
      {value && <input type="hidden" name="id" value={value.id} />}
      <Field label="Name" name={`name-${p}`}>
        <Input id={`name-${p}`} name="name" defaultValue={value?.name} required minLength={2} maxLength={40} />
      </Field>
      <Field label="Description" name={`description-${p}`}>
        <Textarea id={`description-${p}`} name="description" rows={2} defaultValue={value?.description} maxLength={300} />
      </Field>
      <Field label="Group lead" name={`lead-${p}`} hint="The lead is added to the group. Give them the Group Lead role under Members to manage group projects.">
        <Select id={`lead-${p}`} name="lead_id" defaultValue={value?.lead_id ?? ""}>
          <option value="">No lead</option>
          {people.map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}
        </Select>
      </Field>
    </>
  );
}

export default async function Groups() {
  if (!isAdmin(await requireMe())) notFound();
  const db = await createClient();
  const [{ data: groups, error }, { data: people }] = await Promise.all([
    db.from("groups").select("id, name, description, lead_id, group_members(user_id)").order("name"),
    db.from("profiles").select("id, display_name, username").eq("status", "active").order("display_name"),
  ]);

  return (
    <div className="grid gap-12 lg:grid-cols-[1fr_22rem]">
      <section aria-labelledby="all-groups" className="order-2 lg:order-1">
        <SectionTitle id="all-groups">All groups</SectionTitle>
        {error && <Empty title="Couldn’t load groups">{error.message}</Empty>}
        {groups && !groups.length && <Empty title="No groups yet">Create the first group, for example Research or Events.</Empty>}
        <ul className="flex flex-col gap-4">
          {(groups ?? []).map((g) => {
            const memberIds = (g.group_members as { user_id: string }[]).map((m) => m.user_id);
            return (
              <li key={g.id} className="chamfer p-5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-xl">{g.name}</h3>
                  <span className="label"><span className="num text-bone">{memberIds.length}</span> members</span>
                </div>
                {g.description && <p className="mt-1 text-muted">{g.description}</p>}

                <details className="group mt-4 border-t border-line pt-3">
                  <summary className="label cursor-pointer py-1 text-bone hover:text-orange">Members</summary>
                  <ActionForm action={setGroupMembers} submit="Save members" reset={false} small className="mt-3 flex flex-col gap-3">
                    <input type="hidden" name="id" value={g.id} />
                    <fieldset>
                      <legend className="sr-only">Members of {g.name}</legend>
                      <div className="grid max-h-72 gap-1 overflow-y-auto sm:grid-cols-2">
                        {(people ?? []).map((m) => (
                          <label key={m.id} className="flex min-h-10 items-center gap-3 px-1">
                            <input type="checkbox" name="members" value={m.id} defaultChecked={memberIds.includes(m.id)} className="size-4 accent-orange" />
                            <span>{m.display_name} <span className="num text-sm text-muted">{m.username}</span></span>
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  </ActionForm>
                </details>

                <details className="mt-2 border-t border-line pt-3">
                  <summary className="label cursor-pointer py-1 text-bone hover:text-orange">Edit or delete</summary>
                  <div className="mt-3 flex flex-col gap-6">
                    <ActionForm action={saveGroup} submit="Save group" reset={false} small>
                      <GroupFields people={people ?? []} value={g} />
                    </ActionForm>
                    <ActionForm action={deleteGroup} submit="Delete group" variant="danger" small confirm={`Delete ${g.name}? Its channel will be archived.`}>
                      <input type="hidden" name="id" value={g.id} />
                      <p className="text-sm text-muted">Deleting removes memberships and archives the group’s channel. Projects stay, without a group.</p>
                    </ActionForm>
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="new-group" className="order-1 lg:order-2">
        <SectionTitle id="new-group">New group</SectionTitle>
        <ActionForm action={saveGroup} submit="Create group">
          <GroupFields people={people ?? []} />
        </ActionForm>
      </section>
    </div>
  );
}
