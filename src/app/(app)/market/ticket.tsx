"use client";
import { useActionState, useState } from "react";
import { Button, Field, Input, Notice, cx } from "@/components/ui";
import { equityCharges, type ChargeConfig, type Product, type Side } from "@/lib/market/charges";
import { SQUARE_OFF_MINUTE } from "@/lib/market/clock";
import { inr, qty as fmtQty } from "@/lib/market/format";
import { GAMES_OPEN } from "@/lib/market/games-pure";
import { placeOrderAction } from "./actions";
import { useLive } from "./live";

type Props = { id: number; code: string; available: number; fund: number; held: Record<Product, number>; charges: ChargeConfig; leverage: number };

export function Toggle<T extends string>({ legend, name, value, options, onChange }: { legend: string; name: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <fieldset>
      <legend className="label mb-1.5">{legend}</legend>
      <div className="grid grid-flow-col auto-cols-fr border border-line">
        {options.map(([v, l]) => (
          <label key={v} className={cx("flex min-h-11 cursor-pointer items-center justify-center px-2 text-center font-display text-sm font-semibold uppercase tracking-[0.08em] transition-colors duration-150 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-orange",
            value === v ? (v === "sell" ? "bg-red-fill text-bone" : "bg-orange text-ink") : "text-muted hover:text-bone")}>
            <input type="radio" name={name} value={v} checked={value === v} onChange={() => onChange(v)} className="sr-only" />
            {l}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function OrderTicket({ id, code, available: cash, fund, held, charges, leverage }: Props) {
  const { live } = useLive();
  const [state, action, pending] = useActionState(placeOrderAction, null);
  const [side, setSide] = useState<Side>("buy");
  const [product, setProduct] = useState<Product>("CNC");
  const [type, setType] = useState<"market" | "limit">("market");
  const [qty, setQty] = useState("1");
  const [limit, setLimit] = useState("");

  const now = live?.now;
  const last = live?.q[id]?.[0];
  const open = now?.status === "open" && last != null;
  const px = type === "limit" ? Math.round(Number(limit) * 100) || 0 : last ?? 0;
  const n = Math.max(0, Math.floor(Number(qty)) || 0);
  const value = px * n;
  const ch = value ? equityCharges(charges, product, side, value).total : 0;
  const available = product === "HOLD" ? fund : cash; // takeover shares are paid from the separate fund
  const need = side === "buy" ? (product === "MIS" ? Math.ceil(value / leverage) : value) + ch : 0;
  const per = px ? (product === "MIS" ? px / leverage + px * 0.0004 : px * 1.0013) : 0; // rough charges for the max
  const maxBuy = per ? Math.max(0, Math.floor((available - 2400) / per)) : 0;
  const canSell = held[product];
  const misClosed = product === "MIS" && side === "buy" && (now?.minute ?? 0) >= SQUARE_OFF_MINUTE;

  return (
    <form action={action} className="flex flex-col gap-4 border border-line p-4 md:p-5" aria-labelledby="ticket-h">
      <h2 id="ticket-h" className="font-display text-lg">Trade {code}</h2>
      <input type="hidden" name="instrument_id" value={id} />
      <Toggle legend="Action" name="side" value={side} onChange={setSide} options={[["buy", "Buy"], ["sell", "Sell"]]} />
      <Toggle legend="Product" name="product" value={product} onChange={setProduct} options={[["CNC", "Delivery"], ["MIS", `Intraday ${leverage}×`], ...(GAMES_OPEN ? [["HOLD", "Takeover"] as [Product, string]] : [])]} />
      <Toggle legend="Order type" name="type" value={type} onChange={setType} options={[["market", "Market"], ["limit", "Limit"]]} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Quantity" name="qty" hint={side === "buy" ? `Max about ${fmtQty(maxBuy)}` : `You have ${fmtQty(canSell)}`}>
          <Input name="qty" type="number" inputMode="numeric" min={1} step={1} required value={qty} onChange={(e) => setQty(e.target.value)} className="num" aria-describedby="qty-hint" />
        </Field>
        {type === "limit" ? (
          <Field label="Limit price (₹)" name="limit_price">
            <Input name="limit_price" type="number" inputMode="decimal" min={0.01} step={0.01} required value={limit} onChange={(e) => setLimit(e.target.value)} placeholder={last ? (last / 100).toFixed(2) : ""} className="num" />
          </Field>
        ) : (
          <div className="flex flex-col gap-1.5">
            <span className="label">Price</span>
            <span className="num flex min-h-11 items-center text-muted">Market · {last ? inr(last) : "—"}</span>
          </div>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-y-1 border-t border-line pt-3 text-sm">
        <dt className="text-muted">Order value</dt><dd className="num text-right">{inr(value)}</dd>
        <dt className="text-muted">Charges and taxes</dt><dd className="num text-right">{inr(ch)}</dd>
        {side === "buy" ? (
          <><dt className="text-bone">{product === "MIS" ? "Margin needed" : "You pay"}</dt><dd className="num text-right text-bone">{inr(need)}</dd>
            <dt className="text-muted">{product === "HOLD" ? "In your fund" : "Available"}</dt><dd className={cx("num text-right", need > available ? "text-red" : "text-muted")}>{inr(Math.max(0, available))}</dd></>
        ) : product !== "MIS" ? (
          <><dt className="text-bone">You receive</dt><dd className="num text-right text-bone">{inr(Math.max(0, value - ch))}</dd></>
        ) : null}
      </dl>
      {product === "MIS" && <p className="text-sm text-muted">Intraday positions close automatically at 15:20 (₹50 + GST). Short selling isn’t allowed.</p>}
      {product === "HOLD" && <p className="text-sm text-muted">Paid from your takeover fund, not your trading cash. These shares count towards controlling {code}.</p>}
      {type === "limit" && <p className="text-sm text-muted">Limit orders last until today’s close.</p>}

      {state?.error && <Notice tone="error">{state.error}</Notice>}
      {state?.ok && <Notice tone="success">{state.ok}</Notice>}
      <Button type="submit" variant={side === "sell" ? "danger" : "primary"} disabled={!open || pending || misClosed || n < 1} aria-disabled={!open || pending || misClosed}>
        {pending ? "Placing…" : !open ? (now?.status === "open" ? "Not trading yet" : "Market closed") : misClosed ? "Intraday buying closed" : `${side === "buy" ? "Buy" : "Sell"} ${n ? fmtQty(n) : ""} ${code}`}
      </Button>
    </form>
  );
}
