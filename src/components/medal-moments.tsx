"use client";
import { useLayoutEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { ButtonLink } from "@/components/ui";

// shortcut: "seen" lives in this browser, so a medal strikes once per device; move to the database if that annoys anyone
const KEY = "medals-seen";
const read = () => { try { return localStorage.getItem(KEY) ?? "[]"; } catch { return "[]"; } };
const seen = (raw: string | null) => new Set<string>(raw ? JSON.parse(raw) : []);
function markSeen(ids: string[]) {
  try { localStorage.setItem(KEY, JSON.stringify([...new Set([...seen(read()), ...ids])])); } catch {}
  window.dispatchEvent(new Event(KEY));
}
function subscribe(cb: () => void) {
  window.addEventListener("storage", cb); window.addEventListener(KEY, cb);
  return () => { window.removeEventListener("storage", cb); window.removeEventListener(KEY, cb); };
}

/** Plays the strike on a medal the first time this member sees it, then remembers it. */
export function Strike({ id, children }: { id: string; children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => { // before paint, so the medal never shows un-struck first
    if (seen(read()).has(id)) return;
    ref.current?.classList.add("medal-strike");
    markSeen([id]);
  }, [id]);
  return <span ref={ref} className="contents">{children}</span>;
}

/** On the Desk: medals struck recently that this member hasn't looked at yet. */
export function MedalNews({ medals }: { medals: { id: string; badge: string; name: string }[] }) {
  const raw = useSyncExternalStore(subscribe, read, () => null);
  if (raw == null) return null; // server render: we can't know what this browser has seen
  const fresh = medals.filter((m) => !seen(raw).has(m.id));
  if (!fresh.length) return null;
  const names = fresh.map((m) => m.name);
  return (
    <section aria-label="New medal" className="chamfer flex flex-wrap items-center gap-x-6 gap-y-4 p-4 [--edge:var(--color-gold)] md:p-5">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/art/medal-${fresh[0].badge}.webp`} alt="" width={64} height={64} className="medal-strike h-16 w-16" />
      <div className="min-w-0 flex-1">
        <p className="label text-gold">{fresh.length > 1 ? `${fresh.length} medals struck` : "A medal was struck"}</p>
        <p className="mt-1 font-display text-xl font-bold">{names.join(", ")}</p>
      </div>
      <div className="flex gap-2">
        <ButtonLink href="/profile#mint-h" small>See it on your card</ButtonLink>
        <button type="button" onClick={() => markSeen(fresh.map((m) => m.id))} className="min-h-9 px-3 text-sm text-muted hover:text-bone">Dismiss</button>
      </div>
    </section>
  );
}
