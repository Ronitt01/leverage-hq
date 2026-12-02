import Link from "next/link";
import { requireMe, isAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Empty, Field, Input, PageHeader, Panel, Select, Tag, Textarea } from "@/components/ui";
import { ActionForm } from "@/components/form";
import { fmtDate } from "@/lib/format";
import { createProject } from "./actions";
import { PROJECT_LABEL } from "./constants";

export const metadata = { title: "Projects" };

export default async function Projects() {
  const me = await requireMe();
  const db = await createClient();
  const [{ data: projects, error }, { data: groups }, { data: mine }] = await Promise.all([
    db.from("projects").select("id, name, purpose, status, target_date, owner:profiles(display_name), groups(name), tasks(status)").order("created_at", { ascending: false }),
    db.from("groups").select("id, name").order("name"),
    db.from("group_members").select("group_id").eq("user_id", me.id),
  ]);
  if (error) throw new Error(error.message);

  const admin = isAdmin(me);
  const canCreate = admin || me.role === "group_lead";
  const myGroups = new Set((mine ?? []).map((m) => m.group_id));
  const groupOptions = (groups ?? []).filter((g) => admin || myGroups.has(g.id));

  return (
    <div>
      <PageHeader eyebrow="Projects" title="Club work in progress" />

      {canCreate && (
        <details className="mb-10 border-y border-line py-4">
          <summary className="label cursor-pointer text-bone">New project</summary>
          <div className="mt-6 max-w-2xl">
            <ActionForm action={createProject} submit="Create project" reset={false}>
              <Field label="Name" name="name"><Input name="name" required minLength={2} maxLength={80} /></Field>
              <Field label="Purpose" name="purpose"><Textarea name="purpose" rows={3} maxLength={1000} /></Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Group" name="group_id">
                  <Select name="group_id" required={!admin} defaultValue="">
                    {admin ? <option value="">Club-wide</option> : <option value="" disabled>Choose one of your groups</option>}
                    {groupOptions.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                  </Select>
                </Field>
                <Field label="Target date" name="target_date"><Input name="target_date" type="date" /></Field>
              </div>
            </ActionForm>
          </div>
        </details>
      )}

      {projects.length ? (
        <ul className="grid gap-4 md:grid-cols-2">
          {projects.map((p) => {
            const tasks = (p.tasks ?? []) as { status: string }[];
            const done = tasks.filter((t) => t.status === "done").length;
            const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
            const group = (p.groups as unknown as { name: string } | null)?.name;
            return (
              <Panel as="li" key={p.id} className="relative flex flex-col gap-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <h2 className="text-xl">
                    <Link href={`/projects/${p.id}`} className="hover:text-orange after:absolute after:inset-0">{p.name}</Link>
                  </h2>
                  <Tag tone={p.status === "active" ? "orange" : "default"}>{PROJECT_LABEL[p.status]}</Tag>
                </div>
                {p.purpose && <p className="line-clamp-2 text-muted">{p.purpose}</p>}
                <div>
                  <div className="mb-1.5 flex justify-between text-sm">
                    <span className="label">Progress</span>
                    <span className="num"><span className="text-bone">{done}</span><span className="text-muted">/{tasks.length} done</span></span>
                  </div>
                  <div className="h-1.5 bg-line" role="progressbar" aria-label={`${p.name} progress`} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                    <div className="h-full bg-orange" style={{ width: `${pct}%` }} />
                  </div>
                </div>
                <dl className="mt-auto grid grid-cols-3 gap-3 border-t border-line pt-3 text-sm">
                  <div><dt className="label">Group</dt><dd>{group ?? "Club-wide"}</dd></div>
                  <div><dt className="label">Owner</dt><dd className="truncate">{(p.owner as unknown as { display_name: string } | null)?.display_name}</dd></div>
                  <div className="text-right"><dt className="label">Target</dt><dd className="num">{p.target_date ? fmtDate(p.target_date) : "None"}</dd></div>
                </dl>
                <p className="label -mt-2 text-right"><span className="num text-bone">{tasks.length - done}</span> open {tasks.length - done === 1 ? "task" : "tasks"}</p>
              </Panel>
            );
          })}
        </ul>
      ) : (
        <Empty title="No projects yet">{canCreate ? "Create the first project above to give your group a shared board." : "Projects created by admins and group leads appear here."}</Empty>
      )}
    </div>
  );
}
