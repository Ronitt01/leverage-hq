"use client";
import { useActionState, useState } from "react";
import { Button, Input } from "@/components/ui";
import { cancelOrderAction, shareTradeAction } from "./actions";

export function CancelOrder({ id }: { id: number }) {
  const [state, action, pending] = useActionState(cancelOrderAction, null);
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="order_id" value={id} />
      <Button type="submit" variant="ghost" small disabled={pending}>{pending ? "Cancelling…" : "Cancel"}</Button>
      {state?.error && <span role="alert" className="text-sm text-red">{state.error}</span>}
    </form>
  );
}

/** Opens a one-line note field, then posts the trade to #trades. */
export function ShareTrade({ id, shared }: { id: number; shared: boolean }) {
  const [state, action, pending] = useActionState(shareTradeAction, null);
  const [open, setOpen] = useState(false);
  if (shared || state?.ok) return <span className="label">Shared</span>;
  if (!open) return <Button type="button" variant="ghost" small onClick={() => setOpen(true)}>Share this trade</Button>;
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="order_id" value={id} />
      <label className="sr-only" htmlFor={`note-${id}`}>Why you made this trade (optional)</label>
      <Input id={`note-${id}`} name="note" maxLength={500} placeholder="Why? (optional)" className="min-h-9 w-56 py-1.5 text-sm" />
      <Button type="submit" small disabled={pending}>{pending ? "Posting…" : "Post to #trades"}</Button>
      <Button type="button" variant="ghost" small onClick={() => setOpen(false)}>Cancel</Button>
      {state?.error && <span role="alert" className="text-sm text-red">{state.error}</span>}
    </form>
  );
}
