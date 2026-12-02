import Link from "next/link";
import { notFound } from "next/navigation";
import { requireMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Empty, Field, PageHeader, Select, Tag, cx } from "@/components/ui";
import { ActionForm } from "@/components/form";
import { fmtDate } from "@/lib/format";
import { createTask, deleteTask, moveTask, setProjectStatus, updateTask } from "../actions";
import { PROJECT_LABEL, TASK_LABEL, TASK_STATUSES } from "../constants";
import { TaskFields } from "../task-fields";

export default async function ProjectPage({ params }: PageProps<"/projects/[id]">) {
  const { id } = await params;
  const me = await requireMe();
  const db = await createClient();
  const [{ data: p }, { data: tasks, error }, { data: members }, { data: manager }] = await Promise.all([
    db.from("projects").select("id, name, purpose, status, target_date, owner:profiles(display_name), groups(name)").eq("id", id).maybeSingle(),
    db.from("tasks").select("id, title, description, assignee_id, priority, status, due_date, assignee:profiles!tasks_assignee_id_fkey(display_name)").eq("project_id", id).order("due_date", { nullsFirst: false }),
    db.from("profiles").select("id, display_name").eq("status", "active").order("display_name"),
    db.rpc("can_manage_project", { p: id }),
  ]);
  if (!p) notFound();
  if (error) throw new Error(error.message);

  const today = new Date().toISOString().slice(0, 10);
  const group = (p.groups as unknown as { name: string } | null)?.name;
  const owner = (p.owner as unknown as { display_name: string } | null)?.display_name;

  return (
    <div>
      <Link href="/projects" className="label hover:text-bone">← Projects</Link>
      <div className="mt-4">
        <PageHeader eyebrow={group ? `${group} project` : "Club-wide project"} title={p.name}>
          {manager ? (
            <ActionForm action={setProjectStatus} submit="Update" variant="secondary" small quiet className="flex items-end gap-2">
              <input type="hidden" name="id" value={p.id} />
              <Field label="Project status" name="project-status">
                <Select name="status" id="project-status" defaultValue={p.status} className="min-h-9 py-1.5">
                  {Object.entries(PROJECT_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </Select>
              </Field>
            </ActionForm>
          ) : (
            <Tag tone={p.status === "active" ? "orange" : "default"}>{PROJECT_LABEL[p.status]}</Tag>
          )}
        </PageHeader>
      </div>
      <div className="-mt-4 mb-8 flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted">
        <span>Owner: <span className="text-bone">{owner}</span></span>
        <span>Target: <span className="num text-bone">{p.target_date ? fmtDate(p.target_date) : "None"}</span></span>
      </div>
      {p.purpose && <p className="mb-8 max-w-prose">{p.purpose}</p>}

      {manager && (
        <details className="mb-8 border-y border-line py-4">
          <summary className="label cursor-pointer text-bone">Add task</summary>
          <div className="mt-6 max-w-2xl">
            <ActionForm action={createTask} submit="Add task">
              <input type="hidden" name="project_id" value={p.id} />
              <TaskFields uid="new" members={members ?? []} />
            </ActionForm>
          </div>
        </details>
      )}

      {tasks.length === 0 ? (
        <Empty title="No tasks yet">{manager ? "Add the first task above." : "The project owner hasn’t added tasks yet."}</Empty>
      ) : (
        // stacked on small screens, five columns from lg up; never wider than the page
        <div className="grid gap-6 lg:grid-cols-5 lg:gap-3">
          {TASK_STATUSES.map((status) => {
            const col = tasks.filter((t) => t.status === status);
            return (
              <section key={status} aria-labelledby={`col-${status}`} className="min-w-0">
                <h2 id={`col-${status}`} className="mb-3 flex items-baseline justify-between border-b border-line pb-2">
                  <span className="label text-bone">{TASK_LABEL[status]}</span>
                  <span className="num text-sm text-muted">{col.length}</span>
                </h2>
                {col.length === 0 ? (
                  <p className="text-sm text-muted">No tasks</p>
                ) : (
                  <ul className="flex flex-col gap-3">
                    {col.map((t) => {
                      const overdue = !!t.due_date && t.due_date < today && t.status !== "done";
                      const mine = t.assignee_id === me.id;
                      const assignee = (t.assignee as unknown as { display_name: string } | null)?.display_name;
                      return (
                        <li key={t.id} className={cx("border border-l-2 border-line bg-raise p-3", overdue ? "border-l-red" : mine ? "border-l-orange" : "border-l-line")}>
                          <p className="font-semibold leading-snug">{t.title}</p>
                          {t.description && <p className="mt-1 line-clamp-3 text-sm text-muted">{t.description}</p>}
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            {t.priority !== "medium" && <Tag tone={t.priority === "high" ? "orange" : "default"}>{t.priority}</Tag>}
                            {overdue && <Tag tone="red">Overdue</Tag>}
                          </div>
                          <dl className="mt-2 flex justify-between gap-2 text-sm">
                            <div className="min-w-0"><dt className="sr-only">Assignee</dt><dd className="truncate">{assignee ?? <span className="text-muted">Unassigned</span>}{mine && <span className="text-muted"> (you)</span>}</dd></div>
                            <div><dt className="sr-only">Due</dt><dd className={cx("num shrink-0", overdue ? "text-bone" : "text-muted")}>{t.due_date ? fmtDate(t.due_date) : ""}</dd></div>
                          </dl>

                          {(manager || mine) && (
                            <ActionForm action={moveTask} submit="Move" variant="secondary" small quiet className="mt-3 flex items-end gap-2 border-t border-line pt-3">
                              <input type="hidden" name="id" value={t.id} />
                              <div className="min-w-0 flex-1">
                                <label htmlFor={`move-${t.id}`} className="sr-only">Move “{t.title}” to</label>
                                <Select name="status" id={`move-${t.id}`} defaultValue={t.status} className="min-h-9 py-1.5 text-sm">
                                  {TASK_STATUSES.map((s) => <option key={s} value={s}>{TASK_LABEL[s]}</option>)}
                                </Select>
                              </div>
                            </ActionForm>
                          )}

                          {manager && (
                            <details className="mt-2">
                              <summary className="label cursor-pointer hover:text-bone">Edit</summary>
                              <div className="mt-3 flex flex-col gap-4">
                                <ActionForm action={updateTask} submit="Save task" small reset={false}>
                                  <input type="hidden" name="id" value={t.id} />
                                  <TaskFields uid={t.id} task={t} members={members ?? []} />
                                </ActionForm>
                                <ActionForm action={deleteTask} submit="Delete task" variant="ghost" small confirm={`Delete “${t.title}”?`}>
                                  <input type="hidden" name="id" value={t.id} />
                                </ActionForm>
                              </div>
                            </details>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

export async function generateMetadata({ params }: PageProps<"/projects/[id]">) {
  const { data } = await (await createClient()).from("projects").select("name").eq("id", (await params).id).maybeSingle();
  return { title: data?.name ?? "Project" };
}
