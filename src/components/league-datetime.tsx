"use client";
import { useState, useSyncExternalStore } from "react";

const noop = () => () => {};
const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

/**
 * datetime-local input entered in the admin's own timezone; submits an exact ISO timestamp
 * (a bare datetime-local value would be read in the server's timezone, which is UTC on Vercel).
 */
export function DateTimeInput({ name, defaultIso, required }: { name: string; defaultIso?: string; required?: boolean }) {
  // false on the server and during hydration (no viewer timezone there), true afterwards
  const mounted = useSyncExternalStore(noop, () => true, () => false);
  const [typed, setTyped] = useState<string | null>(null);
  const local = typed ?? (mounted && defaultIso ? toLocalInput(defaultIso) : "");
  const iso = local ? new Date(local).toISOString() : (defaultIso ?? "");
  return (
    <>
      <input id={name} type="datetime-local" className="field" value={local} required={required} onChange={(e) => setTyped(e.target.value)} />
      <input type="hidden" name={name} value={iso} />
    </>
  );
}
