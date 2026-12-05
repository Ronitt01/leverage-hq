"use client";
import { useActionState, useState } from "react";
import type { Role } from "@/lib/auth";
import { Select } from "@/components/ui";
import { SubmitButton } from "@/components/form";
import { changeRole } from "../actions";

/** Inline role picker for the members list; a Save button appears only once the role is changed.
 *  Render it with key={role} so it remounts with the saved role after the server re-renders. */
export function RoleSelect({ id, name, role, roles }: { id: string; name: string; role: Role; roles: [Role, string][] }) {
  const [state, action] = useActionState(changeRole, null);
  const [dirty, setDirty] = useState(false);

  // React resets the form after the action runs, so onReset hides the Save button again
  return (
    <form action={action} onReset={() => setDirty(false)} className="flex flex-col gap-1">
      <input type="hidden" name="id" value={id} />
      <div className="flex items-center gap-2">
        <Select id={`role-${id}`} name="role" defaultValue={role} onChange={(e) => setDirty(e.target.value !== role)} aria-label={`Role for ${name}`} className="min-w-44 py-1.5">
          {roles.map(([r, label]) => <option key={r} value={r}>{label}</option>)}
        </Select>
        {dirty && <SubmitButton small pendingText="Saving…">Save</SubmitButton>}
      </div>
      {state?.error && <p role="alert" className="text-sm text-red">{state.error}</p>}
    </form>
  );
}
