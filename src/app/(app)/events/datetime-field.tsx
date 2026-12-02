"use client";
import { useState, useSyncExternalStore } from "react";
import { Field, Input } from "@/components/ui";

const toLocalInput = (iso?: string) => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const noop = () => () => {};

/** datetime-local is wall-clock time in the viewer's zone; the server runs in UTC, so we submit ISO. */
export function DateTimeField({ label, name, id, iso, required }: { label: string; name: string; id: string; iso?: string; required?: boolean }) {
  // the server has no viewer time zone, so the initial value only appears once hydrated
  const client = useSyncExternalStore(noop, () => true, () => false);
  const [edited, setEdited] = useState<string | null>(null);
  const local = edited ?? (client ? toLocalInput(iso) : "");
  const value = local ? new Date(local).toISOString() : "";
  return (
    <Field label={label} name={id}>
      <Input type="datetime-local" id={id} required={required} value={local} onChange={(e) => setEdited(e.target.value)} />
      <input type="hidden" name={name} value={value} />
    </Field>
  );
}
