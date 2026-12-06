"use client";
import { useActionState, useState } from "react";
import { Button, Field, Input, Notice, cx } from "@/components/ui";
import { equityCharges, type ChargeConfig, type Product, type Side } from "@/lib/market/charges";
import { SQUARE_OFF_MINUTE } from "@/lib/market/clock";
import { inr, pct, qty as fmtQty } from "@/lib/market/format";
import { GAMES_OPEN } from "@/lib/market/games-pure";
import { placeOrderAction } from "./actions";
import { useLive } from "./live";

type Props = { id: number; code: string; available: number; fund: number; held: Record<Product, number>; charges: ChargeConfig; leverage: number };
type Kind = "market" | "limit" | "stop" | "target";
const rupees = (paise: number) => (paise / 100).toFixed(2);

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
  const [type, setType] = useState<Kind>("market");
  const [by, setBy] = useState<"qty" | "amount">("qty");
  const [qty, setQty] = useState("1");
  const [amount, setAmount] = useState("");
  const [limit, setLimit] = useState("");
  const [protect, setProtect] = useState(false);
  const [stopAt, setStopAt] = useState("");
  const [targetAt, setTargetAt] = useState("");

  const now = live?.now;
  const last = live?.q[id]?.[0];
  const open = now?.status === "open" && last != null;
  const trigger = type !== "market";
  const px = trigger ? Math.round(Number(limit) * 100) || 0 : last ?? 0;
  const available = product === "HOLD" ? fund : cash; // takeover shares are paid from the separate fund
  const per = px ? (product === "MIS" ? px / leverage + px * 0.0004 : px * 1.0013) : 0; // rough charges for the max
  const maxBuy = per ? Math.max(0, Math.floor((available - 2400) / per)) : 0;
  const canSell = held[product];
  const byAmount = by === "amount" && side === "buy";
  // rupees typed become whole shares at today's price (intraday: the rupees are margin)
  const n = byAmount ? (px ? Math.floor((Number(amount) * 100) / (product === "MIS" ? px / leverage : px)) : 0) : Math.max(0, Math.floor(Number(qty)) || 0);
  const value = px * n;
  const ch = value ? equityCharges(charges, product, side, value).total : 0;
  const need = side === "buy" ? (product === "MIS" ? Math.ceil(value / leverage) : value) + ch : 0;
  const misClosed = product === "MIS" && side === "buy" && (now?.minute ?? 0) >= SQUARE_OFF_MINUTE;
  const share = (f: number) => Math.floor((side === "buy" ? maxBuy : canSell) * f);
  const stopPx = Math.round(Number(stopAt) * 100) || 0;
  const targetPx = Math.round(Number(targetAt) * 100) || 0;
  const canProtect = side === "buy" && type === "market" && product !== "HOLD";
  const types: [Kind, string][] = side === "buy" ? [["market", "Market"], ["limit", "Limit"]]
    : [["market", "Market"], ["limit", "Limit"], ["stop", "Stop-loss"], ["target", "Target"]];
  const presets: [number, string][] = side === "buy" ? [[0.1, "10%"], [0.25, "25%"], [0.5, "50%"], [1, "Max"]] : [[0.25, "25%"], [0.5, "50%"], [1, "All"]];
  const verb = type === "stop" ? "Set stop-loss on" : type === "target" ? "Set target on" : side === "buy" ? "Buy" : "Sell";

  return (
    <form action={action} className="flex flex-col gap-4 border border-line p-4 md:p-5" aria-labelledby={`ticket-h-${id}`}>
      <h2 id={`ticket-h-${id}`} className="font-display text-lg">Trade {code}</h2>
      <input type="hidden" name="instrument_id" value={id} />
      <input type="hidden" name="qty" value={n} />
      <Toggle legend="Action" name="side" value={side} onChange={(v) => { setSide(v); if (v === "buy" && (type === "stop" || type === "target")) setType("market"); }} options={[["buy", "Buy"], ["sell", "Sell"]]} />
      <Toggle legend="Product" name="product" value={product} onChange={setProduct} options={[["CNC", "Delivery"], ["MIS", `Intraday ${leverage}×`], ...(GAMES_OPEN ? [["HOLD", "Takeover"] as [Product, string]] : [])]} />
      <Toggle legend="Order type" name="type" value={type} onChange={setType} options={types} />

      <div className="flex flex-col gap-2">
        {side === "buy" && (
          <div className="flex gap-5 text-sm" role="group" aria-label="Buy by">
            {([["qty", "Shares"], ["amount", "Amount in ₹"]] as const).map(([k, l]) => (
              <button key={k} type="button" aria-pressed={by === k} onClick={() => setBy(k)}
                className={cx("min-h-9 border-b-2 transition-colors duration-150", by === k ? "border-orange text-bone" : "border-transparent text-muted hover:text-bone")}>{l}</button>
            ))}
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          {byAmount ? (
            <Field label="Amount (₹)" name="amount" hint={n ? `≈ ${fmtQty(n)} shares` : "Whole shares only"}>
              <Input name="amount" type="number" inputMode="decimal" min={1} step={1} required value={amount} onChange={(e) => setAmount(e.target.value)} className="num" placeholder="20000" aria-describedby="amount-hint" />
            </Field>
          ) : (
            <Field label="Shares" name="qty_in" hint={side === "buy" ? `Max about ${fmtQty(maxBuy)}` : `You have ${fmtQty(canSell)}`}>
              <Input name="qty_in" type="number" inputMode="numeric" min={1} step={1} required value={qty} onChange={(e) => setQty(e.target.value)} className="num" aria-describedby="qty_in-hint" />
            </Field>
          )}
          {trigger ? (
            <Field label={type === "stop" ? "Sell if it falls to (₹)" : type === "target" ? "Sell when it hits (₹)" : "Limit price (₹)"} name="limit_price">
              <Input name="limit_price" type="number" inputMode="decimal" min={0.01} step={0.01} required value={limit} onChange={(e) => setLimit(e.target.value)}
                placeholder={last ? rupees(type === "stop" ? last * 0.95 : type === "target" ? last * 1.1 : last) : ""} className="num" />
            </Field>
          ) : (
            <div className="flex flex-col gap-1.5">
              <span className="label">Price</span>
              <span className="num flex min-h-11 items-center text-muted">Market · {last ? inr(last) : "—"}</span>
            </div>
          )}
        </div>
        <div className="flex gap-1.5" role="group" aria-label={side === "buy" ? "Use part of your money" : "Sell part of your shares"}>
          {presets.map(([f, l]) => (
            <button key={l} type="button" onClick={() => { setBy("qty"); setQty(String(share(f))); }} disabled={!share(f)}
              className="num min-h-9 flex-1 border border-line text-sm text-muted transition-colors duration-150 hover:border-line-strong hover:text-bone disabled:opacity-40">{l}</button>
          ))}
        </div>
      </div>

      {canProtect && (
        <div className="border-t border-line pt-3">
          <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={protect} onChange={(e) => setProtect(e.target.checked)} className="h-4 w-4 accent-orange" />
            Add a stop-loss and target
          </label>
          {protect && (
            <div className="mt-2 grid grid-cols-2 gap-3">
              <Field label="Stop-loss (₹)" name="stop_price" hint={last && stopPx ? `${pct(stopPx / last - 1, 1)} from now` : "Sells if it falls here"}>
                <Input name="stop_price" type="number" inputMode="decimal" min={0.01} step={0.01} value={stopAt} onChange={(e) => setStopAt(e.target.value)} placeholder={last ? rupees(last * 0.95) : ""} className="num" aria-describedby="stop_price-hint" />
              </Field>
              <Field label="Target (₹)" name="target_price" hint={last && targetPx ? `${pct(targetPx / last - 1, 1)} from now` : "Sells when it gets here"}>
                <Input name="target_price" type="number" inputMode="decimal" min={0.01} step={0.01} value={targetAt} onChange={(e) => setTargetAt(e.target.value)} placeholder={last ? rupees(last * 1.1) : ""} className="num" aria-describedby="target_price-hint" />
              </Field>
            </div>
          )}
        </div>
      )}

      <dl className="grid grid-cols-2 gap-y-1 border-t border-line pt-3 text-sm">
        <dt className="text-muted">Order value</dt><dd className="num text-right">{inr(value)}</dd>
        <dt className="text-muted">Charges and taxes</dt><dd className="num text-right">{inr(ch)}</dd>
        {side === "buy" ? (
          <><dt className="text-bone">{product === "MIS" ? "Margin needed" : "You pay"}</dt><dd className="num text-right text-bone">{inr(need)}</dd>
            <dt className="text-muted">{product === "HOLD" ? "In your fund" : "Available"}</dt><dd className={cx("num text-right", need > available ? "text-red" : "text-muted")}>{inr(Math.max(0, available))}</dd></>
        ) : product !== "MIS" && type !== "stop" && type !== "target" ? (
          <><dt className="text-bone">You receive</dt><dd className="num text-right text-bone">{inr(Math.max(0, value - ch))}</dd></>
        ) : null}
      </dl>
      {/* what's at stake, in rupees, before you commit */}
      {side === "buy" && value > 0 && last != null && (
        <p className="text-sm text-muted">
          A 5% move in {code} makes or loses you about <span className="num text-bone">{inr(Math.round(value * 0.05))}</span>.
          {protect && stopPx > 0 && stopPx < last && <> Your stop caps the loss near <span className="num text-red">{inr((last - stopPx) * n)}</span>.</>}
          {protect && targetPx > last && <> Your target locks in about <span className="num text-bone">{inr((targetPx - last) * n)}</span>.</>}
        </p>
      )}
      {product === "MIS" && <p className="text-sm text-muted">Intraday positions close automatically at 15:20 (₹50 + GST). Short selling isn’t allowed.</p>}
      {product === "HOLD" && <p className="text-sm text-muted">Paid from your takeover fund, not your trading cash. These shares count towards controlling {code}.</p>}
      {type === "limit" && <p className="text-sm text-muted">Limit orders last until today’s close.</p>}
      {(type === "stop" || type === "target") && (
        <p className="text-sm text-muted">{type === "stop" ? "Sells at the market price once it falls to your price." : "Sells once it rises to your price."} It stays open across days until it triggers or you cancel it.</p>
      )}

      {state?.error && <Notice tone="error">{state.error}</Notice>}
      {state?.ok && <Notice tone="success">{state.ok}</Notice>}
      <Button type="submit" variant={side === "sell" ? "danger" : "primary"} disabled={!open || pending || misClosed || n < 1} aria-disabled={!open || pending || misClosed}>
        {pending ? "Placing…" : !open ? (now?.status === "open" ? "Not trading yet" : "Market closed") : misClosed ? "Intraday buying closed" : `${verb} ${n ? fmtQty(n) : ""} ${code}`}
      </Button>
    </form>
  );
}
