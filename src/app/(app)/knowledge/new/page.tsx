import Link from "next/link";
import { requireMe, can, isAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Field, Notice, PageHeader, Select } from "@/components/ui";
import { ActionForm } from "@/components/form";
import { createDocument } from "../actions";
import { DocFields } from "../doc-fields";

export const metadata = { title: "Add resource" };

export default async function NewDocument() {
  const me = await requireMe();
  if (!can(me, ["content_editor"])) {
    return <Notice tone="info">Only admins and content editors can add resources. <Link href="/knowledge" className="underline">Back to the library</Link></Notice>;
  }
  const { data: groups } = await (await createClient()).from("groups").select("id, name").order("name");

  return (
    <div className="max-w-2xl">
      <Link href="/knowledge" className="label hover:text-bone">← Knowledge Hub</Link>
      <div className="mt-4"><PageHeader eyebrow="Knowledge Hub" title="Add a resource" /></div>
      <ActionForm action={createDocument} submit="Save resource" reset={false}>
        <DocFields groups={groups ?? []} />
        <Field label="Status" name="status" hint={isAdmin(me) ? undefined : "An admin publishes it after review."}>
          <Select name="status" defaultValue="draft">
            <option value="draft">Draft: only editors and admins see it</option>
            <option value="review">Submit for review</option>
            {isAdmin(me) && <option value="published">Publish now</option>}
          </Select>
        </Field>
      </ActionForm>
    </div>
  );
}
