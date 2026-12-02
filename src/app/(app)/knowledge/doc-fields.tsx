import { Field, Input, Select, Textarea } from "@/components/ui";
import { CATEGORIES } from "./categories";

type Doc = { title: string; summary: string; category: string; tags: string[]; group_id: string | null };

/** Shared fields for creating and editing a resource. */
export function DocFields({ doc, groups, fileRequired }: { doc?: Doc; groups: { id: string; name: string }[]; fileRequired?: boolean }) {
  return (
    <>
      <Field label="Title" name="title">
        <Input name="title" required minLength={2} maxLength={120} defaultValue={doc?.title} />
      </Field>
      <Field label="Summary" name="summary" hint="Two or three sentences: what it is and who it’s for.">
        <Textarea name="summary" maxLength={2000} defaultValue={doc?.summary} aria-describedby="summary-hint" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Category" name="category">
          <Select name="category" required defaultValue={doc?.category ?? ""}>
            <option value="" disabled>Choose a category</option>
            {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </Select>
        </Field>
        <Field label="Visible to" name="group_id">
          <Select name="group_id" defaultValue={doc?.group_id ?? ""}>
            <option value="">Whole club</option>
            {groups.map((g) => <option key={g.id} value={g.id}>{g.name} group only</option>)}
          </Select>
        </Field>
      </div>
      <Field label="Tags" name="tags" hint="Comma separated, up to 10. Example: dcf, beginner">
        <Input name="tags" defaultValue={doc?.tags.join(", ")} aria-describedby="tags-hint" />
      </Field>
      <Field label={doc ? "Replace file (optional)" : "File"} name="file" hint="PDF, DOCX, XLSX, PPTX, PNG or JPG · 25 MB max. Replacing creates a new version.">
        <Input
          name="file"
          type="file"
          required={fileRequired}
          accept=".pdf,.docx,.xlsx,.pptx,.png,.jpg,.jpeg"
          aria-describedby="file-hint"
          className="file:mr-3 file:border-0 file:bg-raise file:px-3 file:py-1 file:font-display file:text-xs file:font-semibold file:uppercase file:tracking-[0.08em] file:text-bone"
        />
      </Field>
    </>
  );
}
