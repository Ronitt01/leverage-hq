"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireMe, isAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { run, str, need, notify, type ActionState } from "@/lib/server";
import { TASK_STATUSES } from "./constants";

const PRIORITIES = ["low", "medium", "high"];
const PROJECT_STATUSES = ["active", "on_hold", "done"];
const UUID = /^[0-9a-f-]{36}$/i;

const optDate = (fd: FormData, k: string) => {
  const v = str(fd, k);
  if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error("Use a valid date.");
  return v || null;
};

export async function createProject(_: ActionState, fd: FormData): Promise<ActionState> {
  let id = "";
  const res = await run(async () => {
    const me = await requireMe();
    if (!isAdmin(me) && me.role !== "group_lead") throw new Error("Only admins and group leads can create projects.");
    const name = need(fd, "name", "Name");
    if (name.length < 2 || name.length > 80) throw new Error("Name must be 2–80 characters.");
    const group_id = str(fd, "group_id") || null;
    if (!isAdmin(me) && !group_id) throw new Error("Group leads create projects for one of their groups.");
    const { data, error } = await (await createClient()).from("projects")
      .insert({ name, purpose: str(fd, "purpose").slice(0, 1000), group_id, target_date: optDate(fd, "target_date"), owner_id: me.id })
      .select("id").single();
    if (error) throw new Error(error.code === "42501" ? "You can only create projects for groups you lead." : error.message);
    id = data.id;
    revalidatePath("/projects");
  });
  if (res?.error) return res;
  redirect(`/projects/${id}`);
}

export async function setProjectStatus(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    await requireMe();
    const status = need(fd, "status");
    if (!PROJECT_STATUSES.includes(status)) throw new Error("Unknown status.");
    const id = need(fd, "id");
    const { data, error } = await (await createClient()).from("projects").update({ status }).eq("id", id).select("id");
    if (error || !data?.length) throw new Error("Only the project owner, its group lead or an admin can change this.");
    revalidatePath(`/projects/${id}`);
    revalidatePath("/projects");
    return "Status updated.";
  });
}

function taskFields(fd: FormData) {
  const title = need(fd, "title", "Title");
  if (title.length < 2 || title.length > 140) throw new Error("Title must be 2–140 characters.");
  const priority = str(fd, "priority") || "medium";
  const status = str(fd, "status") || "todo";
  const assignee_id = str(fd, "assignee_id") || null;
  if (!PRIORITIES.includes(priority) || !(TASK_STATUSES as readonly string[]).includes(status)) throw new Error("Invalid priority or status.");
  if (assignee_id && !UUID.test(assignee_id)) throw new Error("Choose an assignee from the list.");
  return { title, description: str(fd, "description").slice(0, 2000), priority, status, assignee_id, due_date: optDate(fd, "due_date") };
}

async function tellAssignee(meId: string, assignee: string | null, title: string, projectId: string) {
  if (assignee && assignee !== meId) await notify([assignee], { title: `New task for you: ${title}`, body: "You were assigned a task.", link: `/projects/${projectId}` });
}

export async function createTask(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireMe();
    const project_id = need(fd, "project_id");
    const fields = taskFields(fd);
    const { error } = await (await createClient()).from("tasks").insert({ ...fields, project_id, creator_id: me.id });
    if (error) throw new Error(error.code === "42501" ? "Only project managers can add tasks." : error.message);
    await tellAssignee(me.id, fields.assignee_id, fields.title, project_id);
    revalidatePath(`/projects/${project_id}`);
    return "Task added.";
  });
}

export async function updateTask(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireMe();
    const db = await createClient();
    const { data: task } = await db.from("tasks").select("id, project_id, assignee_id").eq("id", need(fd, "id")).maybeSingle();
    if (!task) throw new Error("Task not found.");
    // RLS lets assignees update their row; full edits are for managers only
    const { data: manager } = await db.rpc("can_manage_project", { p: task.project_id });
    if (!manager) throw new Error("Only project managers can edit task details.");
    const fields = taskFields(fd);
    const { error } = await db.from("tasks").update({ ...fields, updated_at: new Date().toISOString() }).eq("id", task.id);
    if (error) throw new Error(error.message);
    if (fields.assignee_id !== task.assignee_id) await tellAssignee(me.id, fields.assignee_id, fields.title, task.project_id);
    revalidatePath(`/projects/${task.project_id}`);
    return "Task saved.";
  });
}

export async function moveTask(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    await requireMe();
    const status = need(fd, "status");
    if (!(TASK_STATUSES as readonly string[]).includes(status)) throw new Error("Unknown status.");
    const { data, error } = await (await createClient()).from("tasks")
      .update({ status, updated_at: new Date().toISOString() }).eq("id", need(fd, "id")).select("project_id");
    if (error || !data?.length) throw new Error("Only the assignee or a project manager can move this task.");
    revalidatePath(`/projects/${data[0].project_id}`);
    return "Moved.";
  });
}

export async function deleteTask(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    await requireMe();
    const { data, error } = await (await createClient()).from("tasks").delete().eq("id", need(fd, "id")).select("project_id");
    if (error || !data?.length) throw new Error("Only project managers can delete tasks.");
    revalidatePath(`/projects/${data[0].project_id}`);
    return "Task deleted.";
  });
}
