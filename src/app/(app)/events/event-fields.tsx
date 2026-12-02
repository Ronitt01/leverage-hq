import { Field, Input, Textarea } from "@/components/ui";
import { DateTimeField } from "./datetime-field";

type Ev = { title: string; description: string; location: string; starts_at: string; ends_at: string; capacity: number | null };

/** `uid` keeps element ids unique when several event forms share the page. */
export function EventFields({ uid, ev }: { uid: string; ev?: Ev }) {
  const id = (k: string) => `${k}-${uid}`;
  return (
    <>
      <Field label="Title" name={id("title")}><Input name="title" id={id("title")} required minLength={2} maxLength={120} defaultValue={ev?.title} /></Field>
      <Field label="Description" name={id("description")}><Textarea name="description" id={id("description")} rows={3} maxLength={4000} defaultValue={ev?.description} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <DateTimeField label="Starts" name="starts_at" id={id("starts")} iso={ev?.starts_at} required />
        <DateTimeField label="Ends" name="ends_at" id={id("ends")} iso={ev?.ends_at} required />
        <Field label="Location" name={id("location")}><Input name="location" id={id("location")} maxLength={200} defaultValue={ev?.location} /></Field>
        <Field label="Capacity" name={id("capacity")} hint="Leave blank for no limit."><Input name="capacity" id={id("capacity")} type="number" min={1} max={10000} inputMode="numeric" defaultValue={ev?.capacity ?? ""} /></Field>
      </div>
    </>
  );
}
