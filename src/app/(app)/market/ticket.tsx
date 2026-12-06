"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { Button, Field, Input, Notice, cx } from "@/components/ui";
import { equityCharges, type ChargeConfig, type Product, type Side } from "@/lib/market/charges";
import { SQUARE_OFF_MINUTE } from "@/lib/market/clock";
import { inr, pct, qty as fmtQty } from "@/lib/market/format";
import { GAMES_OPEN } from "@/lib/market/games-pure";
import { slip } from "@/lib/market/orders";
import { placeOrderAction } from "./actions";
import { useLive } from "./live";

/** held: shares per product; intraday is negative when short. adv: average shares traded a day, for the price-impact estimate. */
type Props = { id: number; code: string; available: number; fund: number; held: Record<Product, number>; charges: ChargeConfig; leverage: number; adv?: number; initialSide?: Side };
type Kind = "market" | "limit" | "stop" | "target";
const rupees = (paise: number) => (paise / 100).toFixed(2);
const toPaise = (s: string) => Math.round(Number(s) * 100) || 0;

/** True while the user is typing somewhere, so single-key shortcuts stay out of the way. */
export const typing = (e: KeyboardEvent) =>
  e.ctrlKey || e.metaKey || e.altKey || (e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)));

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

export function OrderTicket({ id, code, available: cash, fund, held, charges, leverage, adv, initialSide = "buy" }: Props) {
  const { live } = useLive();
  const [state, action, pending] = useActionState(placeOrderAction, null);
  const form = useRef<HTMLFormElement>(null);
  const [side, setSide] = useState<Side>(initialSide);
  // open on intraday when that's the only position here, so B or S on a short goes straight to buying it back
  const [product, setProduct] = useState<Product>(held.MIS && !held.CNC ? "MIS" : "CNC");
  const [type, setType] = useState<Kind>("market");
  const [by, setBy] = useState<"qty" | "amount" | "risk">("qty");
  const [qty, setQty] = useState("1");
  const [amount, setAmount] = useState("");
  const [risk, setRisk] = useState("");
  const [limit, setLimit] = useState("");
  const [protect, setProtect] = useState(false);
  const [stopAt, setStopAt] = useState("");
  const [targetAt, setTargetAt] = useState("");
  const [trailing, setTrailing] = useState(false);

  // B and S pick the side and jump to the quantity, like a broker's terminal
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (typing(e) || (e.key !== "b" && e.key !== "s")) return;
      e.preventDefault();
      setSide(e.key === "b" ? "buy" : "sell");
      form.current?.querySelector<HTMLInputElement>("input[data-size]")?.focus();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);

  const now = live?.now;
  const last = live?.q[id]?.[0];
  const open = now?.status === "open" && last != null;
  const have = held[product];
  const intraday = product === "MIS";
  // what's there for this side to close or guard: a sell closes a long, a buy closes an intraday short
  const cover = side === "sell" ? Math.max(0, have) : intraday ? Math.max(0, -have) : 0;
  const types: [Kind, string][] = [["market", "Market"], ["limit", "Limit"], ...(cover ? [["stop", "Stop-loss"], ["target", "Target"]] as [Kind, string][] : [])];
  const kind = types.some(([k]) => k === type) ? type : "market";
  const guard = kind === "stop" || kind === "target";
  const entry = !guard && !cover && (side === "buy" || intraday); // opens a long, or an intraday short
  const long = side === "buy";

  const px = kind === "market" ? last ?? 0 : toPaise(limit);
  const available = product === "HOLD" ? fund : cash; // takeover shares are paid from the separate fund
  const per = px ? (intraday ? px / leverage + px * 0.0004 : px * 1.0013) : 0; // rough charges for the max
  const maxOpen = per ? Math.max(0, Math.floor((available - 2400) / per)) : 0;
  const pool = guard || cover ? cover : entry ? maxOpen : 0;

  const bracketable = entry && product !== "HOLD";
  const sizing = bracketable ? by : "qty";
  const bracket = bracketable && (protect || sizing === "risk");
  const stopPx = toPaise(stopAt), targetPx = toPaise(targetAt);
  const stopGap = px && stopPx ? (long ? px - stopPx : stopPx - px) : 0; // loss per share if the stop hits
  const n = sizing === "amount" ? (px ? Math.floor(toPaise(amount) / (intraday ? px / leverage : px)) : 0)
    : sizing === "risk" ? (stopGap > 0 ? Math.floor(toPaise(risk) / stopGap) : 0)
    : Math.max(0, Math.floor(Number(qty)) || 0);
  const value = px * n;
  const ch = value ? equityCharges(charges, product, side, value).total : 0;
  const need = entry ? (intraday ? Math.ceil(value / leverage) : value) + ch : 0;
  const impact = kind === "market" && last && n ? Math.abs(slip(last, n, side, adv) - last) : 0;
  const misClosed = intraday && entry && (now?.minute ?? 0) >= SQUARE_OFF_MINUTE;
  const presets: [number, string][] = guard || cover ? [[0.25, "25%"], [0.5, "50%"], [1, "All"]] : [[0.1, "10%"], [0.25, "25%"], [0.5, "50%"], [1, "Max"]];
  const verb = kind === "stop" ? "Set stop-loss on" : kind === "target" ? "Set target on"
    : long ? (cover ? "Buy back" : "Buy") : intraday && !cover ? "Sell short" : "Sell";
  const exitWord = long ? "Sells" : "Buys back";

  return (
    <form ref={form} action={action} className="flex flex-col gap-4 border border-line p-4 md:p-5" aria-labelledby={`ticket-h-${id}`}>
      <h2 id={`ticket-h-${id}`} className="font-display text-lg">Trade {code}</h2>
      <input type="hidden" name="instrument_id" value={id} />
      <input type="hidden" name="qty" value={n} />
      <input type="hidden" name="type" value={kind} />
      <Toggle legend="Action" name="side" value={side} onChange={setSide} options={[["buy", "Buy"], ["sell", "Sell"]]} />
      <Toggle legend="Product" name="product" value={product} onChange={setProduct} options={[["CNC", "Delivery"], ["MIS", `Intraday ${leverage}×`], ...(GAMES_OPEN ? [["HOLD", "Takeover"] as [Product, string]] : [])]} />
      <Toggle legend="Order type" name="type_pick" value={kind} onChange={setType} options={types} />

      <div className="flex flex-col gap-2">
        {bracketable && (
          <div className="flex gap-5 text-sm" role="group" aria-label="Size the order by">
            {([["qty", "Shares"], ["amount", "Amount in ₹"], ["risk", "Risk"]] as const).map(([k, l]) => (
              <button key={k} type="button" aria-pressed={sizing === k} onClick={() => setBy(k)}
                className={cx("min-h-9 border-b-2 transition-colors duration-150", sizing === k ? "border-orange text-bone" : "border-transparent text-muted hover:text-bone")}>{l}</button>
            ))}
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          {sizing === "amount" ? (
            <Field label="Amount (₹)" name="amount" hint={n ? `≈ ${fmtQty(n)} shares` : "Whole shares only"}>
              <Input data-size name="amount" type="number" inputMode="decimal" min={1} step={1} required value={amount} onChange={(e) => setAmount(e.target.value)} className="num" placeholder="20000" aria-describedby="amount-hint" />
            </Field>
          ) : sizing === "risk" ? (
            <Field label="Most you’ll lose (₹)" name="risk" hint={!stopGap ? "Set a stop-loss below" : n ? `${fmtQty(n)} shares` : "Too small for one share"}>
              <Input data-size name="risk" type="number" inputMode="decimal" min={1} step={1} required value={risk} onChange={(e) => setRisk(e.target.value)} className="num" placeholder="1000" aria-describedby="risk-hint" />
            </Field>
          ) : (
            <Field label="Shares" name="qty_in" hint={guard || cover ? `You ${long ? "are short" : "have"} ${fmtQty(cover)}` : `Max about ${fmtQty(maxOpen)}`}>
              <Input data-size name="qty_in" type="number" inputMode="numeric" min={1} step={1} required value={qty} onChange={(e) => setQty(e.target.value)} className="num" aria-describedby="qty_in-hint" />
            </Field>
          )}
          {kind !== "market" ? (
            <Field label={kind === "stop" ? (long ? "Buy back if it rises to (₹)" : "Sell if it falls to (₹)") : kind === "target" ? (long ? "Buy back when it falls to (₹)" : "Sell when it hits (₹)") : "Limit price (₹)"} name="limit_price">
              <Input name="limit_price" type="number" inputMode="decimal" min={0.01} step={0.01} required value={limit} onChange={(e) => setLimit(e.target.value)}
                placeholder={last ? rupees(kind === "limit" ? last : last * (kind === "stop" ? (long ? 1.05 : 0.95) : long ? 0.9 : 1.1)) : ""} className="num" />
            </Field>
          ) : (
            <div className="flex flex-col gap-1.5">
              <span className="label">Price</span>
              <span className="num flex min-h-11 items-center text-muted">Market · {last ? inr(last) : "—"}</span>
            </div>
          )}
        </div>
        {sizing === "risk" ? (
          <div className="flex gap-1.5" role="group" aria-label="Risk a share of your money">
            {[0.005, 0.01, 0.02].map((f) => (
              <button key={f} type="button" onClick={() => setRisk(String(Math.floor((available * f) / 100)))} disabled={available <= 0}
                className="num min-h-9 flex-1 border border-line text-sm text-muted transition-colors duration-150 hover:border-line-strong hover:text-bone disabled:opacity-40">{f * 100}% of money</button>
            ))}
          </div>
        ) : (
          <div className="flex gap-1.5" role="group" aria-label={cover || guard ? "Part of your position" : "Use part of your money"}>
            {presets.map(([f, l]) => (
              <button key={l} type="button" onClick={() => { setBy("qty"); setQty(String(Math.floor(pool * f))); }} disabled={!Math.floor(pool * f)}
                className="num min-h-9 flex-1 border border-line text-sm text-muted transition-colors duration-150 hover:border-line-strong hover:text-bone disabled:opacity-40">{l}</button>
            ))}
          </div>
        )}
      </div>

      {kind === "stop" && (
        <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" name="trailing" checked={trailing} onChange={(e) => setTrailing(e.target.checked)} className="h-4 w-4 accent-orange" />
          Trail it: the stop follows the price {long ? "down" : "up"}, keeping the same gap
        </label>
      )}

      {bracketable && (
        <div className="border-t border-line pt-3">
          {sizing === "risk" ? <p className="text-sm text-muted">Sizing by risk needs a stop-loss: the shares are worked out so hitting it loses what you set.</p> : (
            <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm">
              <input type="checkbox" checked={protect} onChange={(e) => setProtect(e.target.checked)} className="h-4 w-4 accent-orange" />
              Add a stop-loss and target
            </label>
          )}
          {bracket && (
            <>
              <div className="mt-2 grid grid-cols-2 gap-3">
                <Field label="Stop-loss (₹)" name="stop_price" hint={px && stopPx ? `${pct(stopPx / px - 1, 1)} from entry` : `${exitWord} if it gets here`}>
                  <Input name="stop_price" type="number" inputMode="decimal" min={0.01} step={0.01} required={sizing === "risk"} value={stopAt} onChange={(e) => setStopAt(e.target.value)} placeholder={last ? rupees(last * (long ? 0.95 : 1.05)) : ""} className="num" aria-describedby="stop_price-hint" />
                </Field>
                <Field label="Target (₹)" name="target_price" hint={px && targetPx ? `${pct(targetPx / px - 1, 1)} from entry` : `${exitWord} when it gets here`}>
                  <Input name="target_price" type="number" inputMode="decimal" min={0.01} step={0.01} value={targetAt} onChange={(e) => setTargetAt(e.target.value)} placeholder={last ? rupees(last * (long ? 1.1 : 0.9)) : ""} className="num" aria-describedby="target_price-hint" />
                </Field>
              </div>
              <label className="mt-1 flex min-h-9 cursor-pointer items-center gap-2 text-sm">
                <input type="checkbox" name="trailing" checked={trailing} onChange={(e) => setTrailing(e.target.checked)} className="h-4 w-4 accent-orange" />
                Trailing stop: it follows the price {long ? "up" : "down"}, keeping the same gap
              </label>
              <p className="text-sm text-muted">{kind === "limit" ? "Both go live when your limit order fills." : "Both go live as soon as you’re in."} When one triggers, the other is cancelled.</p>
            </>
          )}
        </div>
      )}

      <dl className="grid grid-cols-2 gap-y-1 border-t border-line pt-3 text-sm">
        <dt className="text-muted">Order value</dt><dd className="num text-right">{inr(value)}</dd>
        <dt className="text-muted">Charges and taxes</dt><dd className="num text-right">{inr(ch)}</dd>
        {impact > 0 && <><dt className="text-muted">Price impact</dt><dd className="num text-right text-red">≈ {inr(impact * n)}</dd></>}
        {entry ? (
          <><dt className="text-bone">{intraday ? "Margin needed" : "You pay"}</dt><dd className="num text-right text-bone">{inr(need)}</dd>
            <dt className="text-muted">{product === "HOLD" ? "In your fund" : "Available"}</dt><dd className={cx("num text-right", need > available ? "text-red" : "text-muted")}>{inr(Math.max(0, available))}</dd></>
        ) : !intraday && !guard ? (
          <><dt className="text-bone">You receive</dt><dd className="num text-right text-bone">{inr(Math.max(0, value - ch))}</dd></>
        ) : null}
      </dl>
      {/* what's at stake, in rupees, before you commit */}
      {entry && value > 0 && last != null && (
        <p className="text-sm text-muted">
          A 5% move in {code} makes or loses you about <span className="num text-bone">{inr(Math.round(value * 0.05))}</span>.
          {bracket && stopGap > 0 && <> Your stop caps the loss near <span className="num text-red">{inr(stopGap * n)}</span>{sizing !== "risk" && available > 0 && <> ({pct((stopGap * n) / available, 1).replace("+", "")} of your money)</>}.</>}
          {bracket && targetPx > 0 && (long ? targetPx > px : targetPx < px) && <> Your target locks in about <span className="num text-bone">{inr(Math.abs(targetPx - px) * n)}</span>.</>}
        </p>
      )}
      {last != null && impact / last >= 0.001 && <p className="text-sm text-muted">Big orders move the price: about ₹{rupees(impact)} a share {long ? "more" : "less"} than {inr(last!)} at this size. A limit order caps it.</p>}
      {intraday && <p className="text-sm text-muted">Intraday positions close automatically at 15:20 (₹50 + GST). You can sell short intraday: sell first, buy back later.</p>}
      {product === "HOLD" && <p className="text-sm text-muted">Paid from your takeover fund, not your trading cash. These shares count towards controlling {code}.</p>}
      {kind === "limit" && <p className="text-sm text-muted">Limit orders last until today’s close.</p>}
      {guard && (
        <p className="text-sm text-muted">{kind === "stop" ? `${exitWord} at the market price once it reaches your price.` : `${exitWord} once it reaches your price.`} It stays open across days until it triggers or you cancel it.</p>
      )}

      {state?.error && <Notice tone="error">{state.error}</Notice>}
      {state?.ok && <Notice tone="success">{state.ok}</Notice>}
      <Button type="submit" variant={side === "sell" ? "danger" : "primary"} disabled={!open || pending || misClosed || n < 1} aria-disabled={!open || pending || misClosed}>
        {pending ? "Placing…" : !open ? (now?.status === "open" ? "Not trading yet" : "Market closed") : misClosed ? "New intraday positions closed" : `${verb} ${n ? fmtQty(n) : ""} ${code}`}
      </Button>
      <p className="hidden text-xs text-muted pointer-fine:block" aria-hidden>Keys: <kbd>B</kbd> buy · <kbd>S</kbd> sell · <kbd>Esc</kbd> close</p>
    </form>
  );
}
