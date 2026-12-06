// Money and number formatting for the market (values arrive in paise).
const inrFmt = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const inr0 = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

export const inr = (paise: number) => `${paise < 0 ? "−" : ""}₹${inrFmt.format(Math.abs(paise) / 100)}`;
export const inrWhole = (paise: number) => `${paise < 0 ? "−" : ""}₹${inr0.format(Math.abs(paise) / 100)}`;
export const price = (paise: number) => inrFmt.format(paise / 100);
export const pct = (x: number, digits = 2) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x * 100).toFixed(digits)}%`;
export const signed = (paise: number) => `${paise > 0 ? "+" : ""}${inr(paise)}`;
export const indexLevel = (x100: number) => inrFmt.format(x100 / 100);
export const qty = (n: number) => inr0.format(n);
/** "Buy 10", or "Stop-loss on 10" / "Target on 10" for the protective sells. */
export const orderText = (o: { side: string; type: string; qty: number }) =>
  `${o.type === "stop" ? "Stop-loss on" : o.type === "target" ? "Target on" : o.side === "buy" ? "Buy" : "Sell"} ${qty(o.qty)}`;
