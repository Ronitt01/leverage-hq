import { Field, Input, Select, Textarea } from "@/components/ui";
import { TASK_LABEL, TASK_STATUSES } from "./constants";

type Task = { title: string; description: string; assignee_id: string | null; priority: string; status: string; due_date: string | null };

/** Task form fields. `uid` keeps element ids unique when several task forms share a page. */
export function TaskFields({ uid, task, members }: { uid: string; task?: Task; members: { id: string; display_name: string }[] }) {
  const id = (k: string) => `${k}-${uid}`;
  return (
    <>
      <Field label="Title" name={id("title")}><Input name="title" id={id("title")} required minLength={2} maxLength={140} defaultValue={task?.title} /></Field>
      <Field label="Description" name={id("description")}><Textarea name="description" id={id("description")} rows={3} maxLength={2000} defaultValue={task?.description} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Assignee" name={id("assignee")}>
          <Select name="assignee_id" id={id("assignee")} defaultValue={task?.assignee_id ?? ""}>
            <option value="">Unassigned</option>
            {members.map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}
          </Select>
        </Field>
        <Field label="Due date" name={id("due")}><Input name="due_date" id={id("due")} type="date" defaultValue={task?.due_date ?? ""} /></Field>
        <Field label="Priority" name={id("priority")}>
          <Select name="priority" id={id("priority")} defaultValue={task?.priority ?? "medium"}>
            <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>
          </Select>
        </Field>
        <Field label="Status" name={id("status")}>
          <Select name="status" id={id("status")} defaultValue={task?.status ?? "todo"}>
            {TASK_STATUSES.map((s) => <option key={s} value={s}>{TASK_LABEL[s]}</option>)}
          </Select>
        </Field>
      </div>
    </>
  );
}
