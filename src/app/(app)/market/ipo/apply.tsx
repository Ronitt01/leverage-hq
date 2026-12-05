"use client";
import { useActionState, useState } from "react";
import { Button, Field, Input, Notice } from "@/components/ui";
import { inr, qty as fmtQty } from "@/lib/market/format";
import { applyIpoAction, cancelIpoAction } from "../actions";

type Props = { id: number; code: string; lot: number; issue: number; maxLots: number; available: number; applied: number | null; marketOpen: boolean };

/** Apply, change or cancel an IPO application. Money is blocked until the allotment. */
export function IpoApply({ id, code, lot, issue, maxLots, available, applied, marketOpen }: Props) {
  const [state, action, pending] = useActionState(applyIpoAction, null);
  const [cancelState, cancelAction, cancelling] = useActionState(cancelIpoAction, null);
  const [lots, setLots] = useState(String(applied ?? 1));
  const n = Math.min(maxLots, Math.max(0, Math.floor(Number(lots)) || 0));
  const amount = n * lot * issue;
  const room = available + (applied ?? 0) * lot * issue;
  const affordable = Math.min(maxLots, Math.floor(room / (lot * issue)));

  return (
    <div className="flex flex-col gap-3">
      <form action={action} className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="instrument_id" value={id} />
        <div className="w-44">
          <Field label="Lots" name={`lots-${id}`} hint={`1 to ${maxLots} · ${fmtQty(lot)} shares each`}>
            <Input id={`lots-${id}`} name="lots" type="number" inputMode="numeric" min={1} max={maxLots} step={1} required value={lots} onChange={(e) => setLots(e.target.value)} className="num" />
          </Field>
        </div>
        <div className="flex min-w-36 flex-col pb-6">
          <span className="label">Amount blocked</span>
          <span className="num text-lg font-semibold">{inr(amount)}</span>
        </div>
        <div className="pb-6">
          <Button type="submit" disabled={pending || !marketOpen || n < 1 || n > affordable}>
            {pending ? "Applying…" : applied ? `Change to ${n} lot${n === 1 ? "" : "s"}` : `Apply for ${n} lot${n === 1 ? "" : "s"}`}
          </Button>
        </div>
      </form>
      {!marketOpen && <p className="text-sm text-muted">Applications are taken while the market is open.</p>}
      {marketOpen && n > affordable && <p className="text-sm text-red">You can afford {affordable} lot{affordable === 1 ? "" : "s"} with your available money.</p>}
      {state?.error && <Notice tone="error">{state.error}</Notice>}
      {state?.ok && <Notice tone="success">{state.ok}</Notice>}
      {applied != null && (
        <form action={cancelAction} className="flex flex-wrap items-center gap-3">
          <input type="hidden" name="instrument_id" value={id} />
          <Button type="submit" variant="ghost" small disabled={cancelling}>{cancelling ? "Cancelling…" : `Cancel my ${code} application`}</Button>
          {cancelState?.error && <span role="alert" className="text-sm text-red">{cancelState.error}</span>}
        </form>
      )}
    </div>
  );
}
