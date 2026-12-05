"use client";
import { useActionState, useState } from "react";
import { Button, Field, Notice, Select } from "@/components/ui";
import { bulkCreateMembers } from "../../actions";

type Props = { groups: { id: string; name: string }[]; roles: [string, string][] };

const csvCell = (s: string) => (/[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s);

export function BulkForm({ groups, roles }: Props) {
  const [state, action, pending] = useActionState(bulkCreateMembers, null);
  const [copied, setCopied] = useState(false);
  const created = state?.created ?? [];
  const failed = state?.failed ?? [];
  const retry = failed.map((x) => x.line).join("\n"); // after a run, only the skipped lines stay in the box

  const copy = async () => {
    await navigator.clipboard.writeText(created.map((c) => `${c.name}\t${c.username}\t${c.password}`).join("\n"));
    setCopied(true);
  };
  const download = () => {
    const csv = ["Name,Member ID,Password", ...created.map((c) => [c.name, c.username, c.password].map(csvCell).join(","))].join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = "new-members.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="flex flex-col gap-10">
      {(created.length > 0 || failed.length > 0) && (
        <section aria-labelledby="bulk-result-h" className="flex flex-col gap-4">
          <h2 id="bulk-result-h" className="font-display text-xl">
            {created.length} account{created.length === 1 ? "" : "s"} created{failed.length ? `, ${failed.length} skipped` : ""}
          </h2>
          {created.length > 0 && (
            <>
              <Notice tone="info">These passwords won’t be shown again. Copy or download them now and send each person theirs privately. They can change it from their profile.</Notice>
              <div className="flex flex-wrap gap-2">
                <Button type="button" onClick={download}>Download CSV</Button>
                <Button type="button" variant="secondary" onClick={copy}>{copied ? "Copied" : "Copy all"}</Button>
              </div>
              <div className="overflow-x-auto">
                <table className="data-table">
                  <thead><tr><th>Name</th><th>Member ID</th><th>Password</th></tr></thead>
                  <tbody>
                    {created.map((c) => (
                      <tr key={c.username}>
                        <td>{c.name}</td>
                        <td className="num">{c.username}</td>
                        <td className="num select-all">{c.password}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          {failed.length > 0 && (
            <div>
              <h3 className="label mb-2">Skipped. Fix these lines and add them again.</h3>
              <ul className="divide-y divide-line border-y border-line">
                {failed.map((f, i) => (
                  <li key={i} className="flex flex-col gap-0.5 py-2.5 text-sm sm:flex-row sm:gap-4">
                    <span className="num sm:w-64 sm:shrink-0">{f.line}</span>
                    <span className="text-muted"><span className="text-red" aria-hidden>▲ </span>{f.reason}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      <form action={action} className="flex flex-col gap-5">
        <Field label="People, one per line" name="people" hint="Full name, then optionally a member ID and an email, separated by commas. You can paste straight from a spreadsheet. Up to 100 at a time.">
          <textarea key={`${created.length}:${retry}`} defaultValue={retry} id="people" name="people" required rows={10} spellCheck={false} aria-describedby="people-hint"
            placeholder={"Aarav Shah\nMeera Iyer, meera.i\nKabir Rao, , kabir@example.com"} className="field num min-h-56 py-3 leading-relaxed" />
        </Field>
        <Field label="Role for everyone" name="role">
          <Select name="role" defaultValue="member">
            {roles.map(([r, label]) => <option key={r} value={r}>{label}</option>)}
          </Select>
        </Field>
        {groups.length > 0 && (
          <fieldset className="flex flex-col gap-2">
            <legend className="label mb-2">Add everyone to groups (optional)</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {groups.map((g) => (
                <label key={g.id} className="flex min-h-11 items-center gap-3 border border-line px-3">
                  <input type="checkbox" name="groups" value={g.id} className="size-4 accent-orange" />
                  {g.name}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {state?.error && <Notice tone="error">{state.error}</Notice>}
        <div><Button type="submit" disabled={pending}>{pending ? "Creating accounts…" : "Create accounts"}</Button></div>
      </form>
    </div>
  );
}
