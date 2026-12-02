// Must match the check constraints on public.tasks / public.projects.
export const TASK_STATUSES = ["backlog", "todo", "in_progress", "review", "done"] as const;
export const TASK_LABEL: Record<(typeof TASK_STATUSES)[number], string> = {
  backlog: "Backlog", todo: "To Do", in_progress: "In Progress", review: "Review", done: "Done",
};
export const PROJECT_LABEL: Record<string, string> = { active: "Active", on_hold: "On hold", done: "Done" };
