"use client";
import { useActionState } from "react";
import { cx } from "@/components/ui";
import { rsvp } from "./actions";

const OPTIONS = [
  { v: "going", l: "I’m in" },
  { v: "maybe", l: "Maybe" },
  { v: "not_going", l: "Can’t make it" },
];

export function RsvpButtons({ eventId, current, full, title }: { eventId: string; current: string | null; full: boolean; title: string }) {
  const [state, action, pending] = useActionState(rsvp, null);
  return (
    <form action={action}>
      <input type="hidden" name="event_id" value={eventId} />
      <fieldset disabled={pending} className="flex flex-wrap gap-2">
        <legend className="sr-only">Your RSVP for {title}</legend>
        {OPTIONS.map((o) => {
          const on = current === o.v;
          const blocked = o.v === "going" && full && !on;
          return (
            <button
              key={o.v}
              type="submit"
              name="status"
              value={o.v}
              aria-pressed={on}
              disabled={blocked}
              title={blocked ? "This event is full" : undefined}
              className={cx(
                "chamfer chamfer-sm min-h-10 px-4 font-display text-xs font-semibold uppercase tracking-[0.08em] disabled:cursor-not-allowed disabled:text-muted",
                on ? "[--edge:var(--color-orange)] [--fill:var(--color-orange)] text-ink" : "text-bone hover:[--edge:var(--color-bone)]",
              )}
            >
              {o.l}
            </button>
          );
        })}
      </fieldset>
      <p aria-live="polite" className="mt-2 min-h-5 text-sm">
        {state?.error ? <span className="text-bone"><span className="label mr-2 text-red">Error</span>{state.error}</span>
          : pending ? <span className="text-muted">Saving…</span>
          : full && current !== "going" ? <span className="text-muted">Full. Going is closed.</span> : null}
      </p>
    </form>
  );
}
