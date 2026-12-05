// Groww-style charges on an equity order. Rates are admin-editable (app_settings.market_charges).
// All money in paise.

export type ChargeConfig = {
  gst_pct: number;
  equity: {
    brokerage_pct: number; brokerage_min: number; brokerage_max: number;
    stt_delivery_pct: number; stt_intraday_sell_pct: number;
    exchange_pct: number; sebi_pct: number; ipft_pct: number;
    stamp_delivery_pct: number; stamp_intraday_pct: number;
    dp_charge: number; square_off_fee: number;
  };
  fo: Record<string, number>;
};

/** HOLD: delivery shares bought with the takeover fund. They count towards control and are charged like delivery. */
export type Product = "CNC" | "MIS" | "HOLD";
export type Side = "buy" | "sell";

export function equityCharges(cfg: ChargeConfig, product: Product, side: Side, value: number) {
  const e = cfg.equity;
  const delivery = product !== "MIS";
  const pct = (p: number) => (value * p) / 100;
  const brokerage = Math.max(e.brokerage_min * 100, Math.min(e.brokerage_max * 100, pct(e.brokerage_pct)));
  const stt = delivery ? pct(e.stt_delivery_pct) : side === "sell" ? pct(e.stt_intraday_sell_pct) : 0;
  const exchange = pct(e.exchange_pct);
  const sebi = pct(e.sebi_pct);
  const ipft = pct(e.ipft_pct);
  const stamp = side === "buy" ? pct(delivery ? e.stamp_delivery_pct : e.stamp_intraday_pct) : 0;
  const gst = ((brokerage + exchange + sebi + ipft) * cfg.gst_pct) / 100;
  const dp = delivery && side === "sell" ? e.dp_charge * 100 : 0;
  const parts = { brokerage, stt, exchange, sebi, ipft, stamp, gst, dp };
  const rounded = Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, Math.round(v)])) as typeof parts;
  return { ...rounded, total: Object.values(rounded).reduce((a, b) => a + b, 0) };
}

/** Fee for an intraday position the system closes at 15:20, GST included. */
export const squareOffFee = (cfg: ChargeConfig) => Math.round(cfg.equity.square_off_fee * 100 * (1 + cfg.gst_pct / 100));

/** Futures and options charges on one order. value: contract value for futures, premium x quantity for options. */
export function foCharges(cfg: ChargeConfig, option: boolean, side: Side, value: number) {
  const f = cfg.fo;
  const pct = (p: number) => (value * (p ?? 0)) / 100;
  const brokerage = (f.brokerage_per_order ?? 0) * 100;
  const stt = side === "sell" ? pct(option ? f.stt_options_sell_pct : f.stt_futures_sell_pct) : 0;
  const exchange = pct(option ? f.exchange_options_pct : f.exchange_futures_pct);
  const sebi = pct(cfg.equity.sebi_pct);
  const ipft = pct(option ? f.ipft_options_pct : f.ipft_futures_pct);
  const stamp = side === "buy" ? pct(option ? f.stamp_options_pct : f.stamp_futures_pct) : 0;
  const gst = ((brokerage + exchange + sebi + ipft) * cfg.gst_pct) / 100;
  const parts = { brokerage, stt, exchange, sebi, ipft, stamp, gst };
  const rounded = Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, Math.round(v)])) as typeof parts;
  return { ...rounded, total: Object.values(rounded).reduce((a, b) => a + b, 0) };
}
