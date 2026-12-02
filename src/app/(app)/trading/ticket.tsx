"use client";
import { useActionState, useState } from "react";
import { Field, Input, Notice, Select, Textarea } from "@/components/ui";
import { SubmitButton } from "@/components/form";
import { fmtMoney } from "@/lib/format";
import { buyCost } from "./_lib/rules";
import { placeOrder } from "./actions";

type Props = {
  symbol: string; name: string; price: number | null; cash: number; positionQty: number;
  orderKey: string; thesis: { id: string; text: string } | null;
};

/** Order ticket for one eligible symbol. Every rule is re-checked on the server; this only previews them. */
export function Ticket({ symbol, name, price, cash, positionQty, orderKey, thesis }: Props) {
  const [state, action] = useActionState(placeOrder, null);
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [type, setType] = useState<"market" | "limit">(price === null ? "limit" : "market");
  const [qty, setQty] = useState("1");
  const [limit, setLimit] = useState(price ? price.toFixed(2) : "");
  const q = Number(qty);
  const cost = side === "buy" && Number.isInteger(q) && q > 0 ? buyCost(q, type, Number(limit) || null, price) : null;

  return (
    <form
      key={orderKey}
      action={action}
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        const what = `${side === "buy" ? "Buy" : "Sell"} ${qty} ${symbol} at ${type === "limit" ? `limit $${limit}` : "market"} (day order) on your paper account?`;
        if (!window.confirm(what)) e.preventDefault();
      }}
    >
      <input type="hidden" name="symbol" value={symbol} />
      <input type="hidden" name="idempotency_key" value={orderKey} />
      <div>
        <p className="font-display text-2xl font-semibold">{symbol}</p>
        <p className="text-sm text-muted">{name}</p>
        <p className="mt-2 text-sm">
          <span className="label mr-2">Last IEX price</span>
          <span className="num">{price === null ? "Unavailable" : fmtMoney(price)}</span>
        </p>
      </div>

      <fieldset className="grid grid-cols-2 gap-2">
        <legend className="label mb-1.5">Side</legend>
        {(["buy", "sell"] as const).map((s) => (
          <label key={s} className={`chamfer chamfer-sm flex min-h-11 cursor-pointer items-center justify-center gap-2 font-display text-sm font-semibold uppercase tracking-[0.08em] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-orange ${side === s ? "[--edge:var(--color-orange)] text-orange" : "text-muted"} ${s === "sell" && positionQty <= 0 ? "cursor-not-allowed opacity-50" : ""}`}>
            <input type="radio" name="side" value={s} checked={side === s} onChange={() => setSide(s)} disabled={s === "sell" && positionQty <= 0} className="sr-only" />
            {s}
          </label>
        ))}
      </fieldset>
      {positionQty > 0 ? (
        <p className="text-sm text-muted">You hold <span className="num text-bone">{positionQty}</span> shares.</p>
      ) : (
        <p className="text-sm text-muted">You don’t hold {symbol}, so you can only buy. Short selling is not allowed.</p>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Field label="Order type" name="type">
          <Select name="type" value={type} onChange={(e) => setType(e.target.value as "market" | "limit")}>
            <option value="market" disabled={price === null}>Market</option>
            <option value="limit">Limit</option>
          </Select>
        </Field>
        <Field label="Shares" name="qty" hint="Whole shares only">
          <Input name="qty" type="number" inputMode="numeric" min={1} step={1} required value={qty} onChange={(e) => setQty(e.target.value)} className="num text-right" />
        </Field>
      </div>
      {type === "limit" && (
        <Field label="Limit price (USD)" name="limit_price">
          <Input name="limit_price" type="number" inputMode="decimal" min={0.01} step={0.01} required value={limit} onChange={(e) => setLimit(e.target.value)} className="num text-right" />
        </Field>
      )}
      <p className="text-xs text-muted">Day order, regular hours only. Unfilled orders expire at the close.</p>

      {side === "buy" ? (
        <>
          <dl className="grid grid-cols-2 gap-y-1 border-y border-line py-3 text-sm">
            <dt className="label">Estimated cost</dt>
            <dd className="num text-right">{cost === null ? "—" : fmtMoney(cost)}</dd>
            <dt className="label">Your cash</dt>
            <dd className="num text-right">{fmtMoney(cash)}</dd>
          </dl>
          {type === "market" && <p className="-mt-2 text-xs text-muted">Market buys are checked at the last price plus 2% to cover movement.</p>}
          {cost !== null && cost > cash && <Notice tone="error">That’s more than your cash. Margin is not allowed.</Notice>}

          <div className="flex flex-col gap-4">
            <p className="label text-bone">Your thesis · locked once the order is sent</p>
            <Field label="Why will this stock move?" name="thesis" hint="At least 40 characters">
              <Textarea name="thesis" required minLength={40} maxLength={2000} />
            </Field>
            <Field label="Catalyst" name="catalyst" hint="What event or change do you expect?">
              <Input name="catalyst" required maxLength={300} />
            </Field>
            <Field label="Expected holding period" name="horizon">
              <Input name="horizon" required maxLength={100} placeholder="e.g. 3 months" />
            </Field>
            <Field label="Key risk" name="risk">
              <Input name="risk" required maxLength={300} />
            </Field>
            <Field label="Invalidation condition" name="invalidation" hint="What would prove you wrong?">
              <Input name="invalidation" required maxLength={300} />
            </Field>
          </div>
        </>
      ) : (
        <div className="border-l-2 border-line pl-3 text-sm">
          <p className="label">Linked thesis</p>
          <p className="mt-1 line-clamp-3 text-muted">{thesis ? thesis.text : "No club thesis for this stock. The sale is recorded without one."}</p>
        </div>
      )}

      {state?.error && <Notice tone="error">{state.error}</Notice>}
      {state?.ok && <Notice tone="success">{state.ok}</Notice>}
      <div><SubmitButton pendingText="Sending to Alpaca…">{side === "buy" ? "Send buy order" : "Send sell order"}</SubmitButton></div>
    </form>
  );
}
