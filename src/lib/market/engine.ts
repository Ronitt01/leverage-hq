import "server-only";
import { createAdminClient } from "@/lib/supabase/server";
import { DAY_MINUTES, SQUARE_OFF_MINUTE, clockMs, marketNow, slotOf, type Clock, type MarketNow } from "./clock";
import { all, avgVolume, getClock, getConfig, getInstruments, loadDay, type Instrument, type Rules } from "./data";
import { misFill, opening, slip, trailed, triggered } from "./orders";
import { indexAt, priceAt, type DayData } from "./prices";
import { equityCharges, foCharges, squareOffFee, type ChargeConfig, type Product, type Side } from "./charges";
import { INDEX, INDEX_CODE, contractLabel, ivFromCloses, lotDay, lotSize, marginPerUnit, parseKey, priceOf as foPriceOf, tradable, validStrike, type Contract } from "./fo";
import { inr, price as fmtPrice, qty as fmtQty } from "./format";
import { GAMES_OPEN } from "./games-pure";
import { navOf, NAV_START } from "./club";

// "Settle on read": nothing runs on a timer. Whenever a member's account is touched, everything that
// should have happened since the last visit (limit fills, 15:20 square-off, loan interest, demergers,
// end-of-day snapshots) is replayed in order and saved in one atomic commit.

type Account = {
  user_id: string; cash: number; fund: number; loan: number; opened_day: number; settled_day: number; version: number;
  resets: number; reset_day: number | null; liquidated_day: number | null;
};
/** qty is negative for an intraday short. Delivery and takeover positions are always long. */
export type Position = { instrument_id: number; product: Product; qty: number; avg_price: number };
/** stop: exit at market once the price moves against the position to limit_price (a sell for a long, a buy for a short).
 *  target: exit once it moves in favour to limit_price. Both protect a position, so they stay open across days until
 *  they trigger, are cancelled, or the position is gone. A stop with `trail` follows the price that far behind it. */
export type OrderType = "market" | "limit" | "stop" | "target";
const protective = (o: Order) => o.type === "stop" || o.type === "target";
export type Order = {
  id?: number; ref?: string; instrument_id: number; side: Side; product: Product; type: OrderType; qty: number;
  limit_price: number | null; status: "open" | "filled" | "cancelled"; day: number; minute: number;
  fill_price: number | null; filled_minute: number | null; charges: number | null; reason: string | null;
  /** trailing distance (stops); bracket legs placed when an entry fills; profit realised by the fill */
  trail?: number | null; stop_price?: number | null; target_price?: number | null; pnl?: number | null;
};
type Ledger = { day: number; kind: string; amount: number; loan_change?: number; note: string; order_id?: number; order_ref?: string };
type Action = { day: number; parent_id: number; child_id: number; ratio: number };
export type Ipo = {
  instrument_id: number; announce_day: number; open_day: number; close_day: number; listing_day: number;
  issue_price: number; lot: number; max_lots: number; retail_sub: number; gmp: number[]; gmp_override: number | null; allotted: boolean;
};
export type Application = {
  instrument_id: number; lots: number; amount: number; applied_day: number;
  status: "applied" | "allotted" | "not_allotted" | "listed" | "cancelled"; allotted_lots: number | null;
};

export type FoPos = { contract: string; qty: number; lot: number; avg_price: number; mark: number };
export type FoTrade = { contract: string; side: Side; qty: number; lot: number; price: number; charges: number; day: number; minute: number; reason: string | null };

export type Ctx = {
  clock: Clock; now: MarketNow; rules: Rules; charges: ChargeConfig;
  inst: Map<number, Instrument>; actions: Action[]; ipos: Map<number, Ipo>;
  /** average shares traded a day, by instrument: how much a market order moves the price */
  adv: Record<number, number>;
};

class Book {
  positions = new Map<string, Position>();
  changed = new Map<number, Order>();
  created: Order[] = [];
  ledger: Ledger[] = [];
  snaps: { day: number; net_worth: number }[] = [];
  apps = new Map<number, Application>();
  appsChanged = new Set<number>();
  fo = new Map<string, FoPos>();
  foTrades: FoTrade[] = [];
  /** Live F&O figures, worked out after catching up: margin blocked, value (option premiums + futures P&L since the last settlement), and futures losses not yet settled. */
  foMargin = 0;
  foNow = 0;
  foLoss = 0;
  /** Units held in managed funds, their unit price at a day's close, and what they're worth at the last close. */
  stakes: { fund_id: number; units: number }[] = [];
  nav: ((fund: number, day: number) => number) | null = null;
  fundNow = 0;
  private refs = 0;
  readonly start: string;
  private readonly foStart: string;
  constructor(public acc: Account, positions: Position[], public open: Order[], apps: Application[] = [], fo: FoPos[] = []) {
    for (const p of positions) this.positions.set(`${p.instrument_id}:${p.product}`, p);
    for (const a of apps) this.apps.set(a.instrument_id, a);
    for (const p of fo) this.fo.set(p.contract, p);
    this.start = JSON.stringify(acc);
    this.foStart = JSON.stringify(fo);
  }
  setFo(p: FoPos) {
    if (p.qty !== 0) this.fo.set(p.contract, p);
    else this.fo.delete(p.contract);
  }
  setApp(a: Application) { this.apps.set(a.instrument_id, a); this.appsChanged.add(a.instrument_id); }
  /** Money sitting in IPO applications, or in allotted shares that haven't listed yet. */
  ipoHeld() {
    let x = 0;
    for (const a of this.apps.values()) x += a.status === "applied" ? a.amount : a.status === "allotted" ? (a.amount / a.lots) * (a.allotted_lots ?? 0) : 0;
    return Math.round(x);
  }
  pos(id: number, product: Product) { return this.positions.get(`${id}:${product}`); }
  setPos(p: Position) {
    if (p.qty !== 0) this.positions.set(`${p.instrument_id}:${p.product}`, p);
    else this.positions.delete(`${p.instrument_id}:${p.product}`);
  }
  newOrder(o: Omit<Order, "ref">) {
    const order = { ...o, ref: `n${++this.refs}` };
    this.created.push(order);
    return order;
  }
  touch(o: Order) { if (o.id) this.changed.set(o.id, o); }
  get dirty() { return this.created.length + this.changed.size + this.ledger.length + this.snaps.length + this.appsChanged.size + this.foTrades.length > 0 || JSON.stringify(this.acc) !== this.start || JSON.stringify([...this.fo.values()]) !== this.foStart; }
}

const db = () => createAdminClient();
const round2 = (x: number) => Math.round(x * 100) / 100;
const code = (ctx: Ctx, id: number) => ctx.inst.get(id)?.code ?? `#${id}`;

async function context(): Promise<Ctx> {
  const [clock, cfg, list, actions, ipos] = await Promise.all([
    getClock(), getConfig(), getInstruments(),
    db().from("market_actions").select("day, parent_id, child_id, ratio").then(({ data }) => (data ?? []).map((a) => ({ ...a, ratio: Number(a.ratio) }))),
    getIpos(),
  ]);
  const now = marketNow(clock);
  // the draw runs once per IPO, before any account is settled past its last subscription day
  for (const i of ipos.values()) {
    if (i.allotted || i.close_day > now.completed) continue;
    const { error } = await db().rpc("market_ipo_allot", { p_instrument: i.instrument_id });
    if (error) throw error;
    i.allotted = true;
  }
  // without volume figures orders simply fill without impact
  const adv = await avgVolume(now.completed).catch(() => ({}));
  return { clock, now, rules: cfg.rules, charges: cfg.charges, inst: new Map(list.map((i) => [i.id, i])), actions, ipos, adv };
}

export async function getIpos() {
  const { data, error } = await db().from("market_ipos")
    .select("instrument_id, announce_day, open_day, close_day, listing_day, issue_price, lot, max_lots, retail_sub, gmp, gmp_override, allotted");
  if (error) throw error;
  return new Map((data ?? []).map((i) => [i.instrument_id, { ...i, retail_sub: Number(i.retail_sub) } as Ipo]));
}

/** Records which real date each finished day was played on, before the clock can be moved. */
export async function syncDayLog(clock: Clock, now: MarketNow) {
  if (clock.anchor_date == null || now.completed < 1) return;
  const { data } = await db().from("market_day_log").select("day").order("day", { ascending: false }).limit(1);
  const last = data?.[0]?.day ?? 0;
  const rows = [];
  for (let d = Math.max(last + 1, clock.start_day ?? 1); d <= now.completed; d++) {
    const cut = clock.paused_day === d && clock.paused_minute != null && clock.paused_minute < DAY_MINUTES;
    rows.push({ day: d, played_on: slotOf(clock, d).date, end_minute: cut ? clock.paused_minute! : DAY_MINUTES });
  }
  for (let i = 0; i < rows.length; i += 500) {
    await db().from("market_day_log").upsert(rows.slice(i, i + 500), { onConflict: "day", ignoreDuplicates: true });
  }
}

// ---------------------------------------------------------------- loading and saving
async function loadBook(userId: string, ctx: Ctx) {
  let { data: acc } = await db().from("market_accounts").select("*").eq("user_id", userId).maybeSingle();
  if (!acc) {
    const start = { user_id: userId, cash: ctx.rules.starting_cash, loan: 0, opened_day: ctx.now.completed, settled_day: ctx.now.completed };
    await db().from("market_accounts").upsert(start, { onConflict: "user_id", ignoreDuplicates: true });
    ({ data: acc } = await db().from("market_accounts").select("*").eq("user_id", userId).single());
    await db().from("market_ledger").insert({ user_id: userId, day: ctx.now.completed, kind: "start", amount: ctx.rules.starting_cash, note: "Starting cash" });
  }
  const [pos, open, apps, fo, stakes] = await Promise.all([
    db().from("market_positions").select("instrument_id, product, qty, avg_price").eq("user_id", userId),
    db().from("market_orders").select("*").eq("user_id", userId).eq("status", "open").order("id"),
    db().from("market_ipo_applications").select("instrument_id, lots, amount, applied_day, status, allotted_lots").eq("user_id", userId).in("status", ["applied", "allotted"]),
    db().from("market_fo_positions").select("contract, qty, lot, avg_price, mark").eq("user_id", userId),
    db().from("market_fund_stakes").select("fund_id, units").eq("user_id", userId),
  ]);
  const a = acc!;
  const book = new Book(
    { user_id: a.user_id, cash: Number(a.cash), fund: Number(a.fund), loan: Number(a.loan), opened_day: a.opened_day, settled_day: a.settled_day, version: a.version, resets: a.resets, reset_day: a.reset_day, liquidated_day: a.liquidated_day },
    (pos.data ?? []).map((p) => ({ ...p, avg_price: Number(p.avg_price) })),
    (open.data ?? []).map((o) => ({ ...o, minute: Number(o.minute), limit_price: o.limit_price, filled_minute: o.filled_minute == null ? null : Number(o.filled_minute), charges: o.charges == null ? null : Number(o.charges) })),
    (apps.data ?? []).map((a) => ({ ...a, amount: Number(a.amount) }) as Application),
    (fo.data ?? []).map((p) => ({ ...p, avg_price: Number(p.avg_price), mark: Number(p.mark) })),
  );
  book.stakes = (stakes.data ?? []).map((s) => ({ fund_id: s.fund_id, units: Number(s.units) }));
  if (book.stakes.length) book.nav = await fundNavs(book.stakes.map((s) => s.fund_id));
  return book;
}

/** Unit price of each fund at any day's close: the manager's latest snapshot by then, against launch.
 *  shortcut: a manager not caught up yet prices at their last snapshot; the board catches everyone up, so it evens out. */
export async function fundNavs(ids: number[]) {
  const { data: funds, error } = await db().from("market_funds").select("id, manager_id, base_day, base_worth").in("id", ids);
  if (error) throw error;
  const list = (funds ?? []).map((f) => ({ ...f, base_worth: Number(f.base_worth) }));
  const managers = list.map((f) => f.manager_id);
  const [snaps, fees] = list.length ? await Promise.all([
    all<{ user_id: string; day: number; net_worth: number }>((a, b) => db().from("market_snapshots").select("user_id, day, net_worth").in("user_id", managers)
      .gte("day", Math.min(...list.map((f) => f.base_day))).order("user_id").order("day").range(a, b)),
    all<{ fund_id: number; day: number; amount: number }>((a, b) => db().from("market_fund_flows").select("fund_id, day, amount").in("fund_id", ids).eq("kind", "fee").order("id").range(a, b)),
  ]) : [[], []];
  return (fund: number, day: number) => {
    const f = list.find((x) => x.id === fund);
    if (!f) return 0;
    const s = snaps.filter((x) => x.user_id === f.manager_id && x.day >= f.base_day && x.day <= day).at(-1);
    if (!s) return NAV_START;
    const paid = fees.filter((x) => x.fund_id === fund && x.day <= s.day).reduce((t, x) => t + Number(x.amount), 0);
    return navOf(f.base_worth, Number(s.net_worth), paid);
  };
}
const stakeValue = (book: Book, day: number) => Math.round(book.stakes.reduce((t, s) => t + s.units * book.nav!(s.fund_id, day), 0));

async function commit(book: Book) {
  const strip = (o: Order) => ({ ...o, minute: Math.round(o.minute * 1000) / 1000, filled_minute: o.filled_minute == null ? null : Math.round(o.filled_minute * 1000) / 1000 });
  const { data, error } = await db().rpc("market_commit", {
    p_user: book.acc.user_id,
    p_version: book.acc.version,
    p_account: book.acc,
    p_positions: [...book.positions.values()].map((p) => ({ ...p, avg_price: round2(p.avg_price) })),
    p_order_updates: [...book.changed.values()].map(strip),
    p_new_orders: book.created.map(strip),
    p_ledger: book.ledger.map((l) => ({ ...l, amount: Math.round(l.amount), loan_change: Math.round(l.loan_change ?? 0) })),
    p_snapshots: book.snaps,
    p_ipo: [...book.appsChanged].map((id) => {
      const { instrument_id, lots, amount, applied_day, status } = book.apps.get(id)!;
      return { instrument_id, lots, amount, applied_day, status };
    }),
    p_fo_positions: [...book.fo.values()].map((p) => ({ ...p, avg_price: Math.round(p.avg_price), mark: Math.round(p.mark) })),
    p_fo_trades: book.foTrades.map((t) => ({ ...t, minute: Math.round(t.minute * 1000) / 1000 })),
  });
  if (error) throw error;
  if (data == null) return false;
  for (const o of book.created) o.id = (data as Record<string, number>)[o.ref!];
  return true;
}

/** Load, catch up, apply `fn`, save. Retries if another tab changed the account at the same moment. */
export async function mutate<T>(userId: string, fn?: (book: Book, ctx: Ctx) => Promise<T> | T, shared?: Ctx) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const ctx = attempt === 0 && shared ? shared : await context();
    if (!shared || attempt > 0) await syncDayLog(ctx.clock, ctx.now);
    const book = await loadBook(userId, ctx);
    const held = delivery(book);
    await advance(book, ctx);
    book.fundNow = stakeValue(book, ctx.now.completed);
    await payBoardFees(book, ctx);
    const result = fn ? await fn(book, ctx) : (undefined as T);
    if (!book.dirty) return { book, ctx, result };
    if (await commit(book)) {
      await syncControl(held, book, ctx);
      return { book, ctx, result };
    }
  }
  throw new Error("Your account was busy. Try again.");
}
export const settle = (userId: string) => mutate(userId);

// ---------------------------------------------------------------- takeovers
// Each company has a club float. Hold at least CONTROL_PCT of it in delivery shares, more than anyone else, and you
// control it; every replay day you end in control pays a board fee into your cash.
// Takeover stakes are bought with a separate fund (product HOLD), so takeovers never eat into the trading account.
export const FUND_START = 10_000_000_000; // paise: ₹10 crore; keep in step with the market_accounts.fund default
export const FLOAT_VALUE = 5_000_000_000; // paise: ₹5 crore of shares at the company's first price, so control costs ~₹1.3 crore
export const CONTROL_PCT = 26;
export const BOARD_FEE = 0.0002; // of the float's value at that day's close, per replay day in control

const delivery = (book: Book) => new Map([...book.positions.values()].filter((p) => p.product === "HOLD").map((p) => [p.instrument_id, p.qty]));

/** Float size in shares, fixed by the close on the replay's first day (or the listing day, if later). */
export async function floats(ids: number[], ctx: Ctx) {
  const start = Math.max(1, ctx.clock.start_day ?? 1);
  const byDay = new Map<number, number[]>();
  for (const id of ids) {
    const d = Math.max(start, ctx.inst.get(id)?.first_day ?? start);
    byDay.set(d, [...(byDay.get(d) ?? []), id]);
  }
  const out = new Map<number, number>();
  await Promise.all([...byDay].map(async ([day, list]) => {
    const { data, error } = await db().from("market_daily").select("instrument_id, c").eq("day", day).in("instrument_id", list);
    if (error) throw error;
    for (const r of data ?? []) out.set(r.instrument_id, Math.max(1, Math.round(FLOAT_VALUE / r.c)));
  }));
  return out;
}
export const controlMin = (float: number) => Math.ceil((float * CONTROL_PCT) / 100);

/** After a save that changed delivery holdings, re-decide control of those companies. */
async function syncControl(held: Map<number, number>, book: Book, ctx: Ctx) {
  if (!GAMES_OPEN) return; // no takeover stakes can exist while the games are closed
  const now = delivery(book);
  const ids = [...new Set([...held.keys(), ...now.keys()])].filter((id) => (held.get(id) ?? 0) !== (now.get(id) ?? 0));
  if (!ids.length) return;
  // shortcut: a change counts from the day being traded (the next day when shut), not the exact fill day of a limit order filled while catching up
  const day = ctx.now.status === "open" ? ctx.now.day : ctx.now.completed + 1;
  const fl = await floats(ids, ctx);
  for (const id of ids) {
    const f = fl.get(id);
    if (!f) continue;
    const { error } = await db().rpc("market_control_sync", { p_instrument: id, p_day: day, p_min: controlMin(f) });
    // the trade is already saved; a failed sync only leaves control stale until the next trade in this company
    if (error) console.error("market_control_sync", id, error.message);
  }
}

/** Board fees for every finished day in control since the last payment (the last board_fee ledger day). */
async function payBoardFees(book: Book, ctx: Ctx) {
  // closed games: skip the games tables entirely, so the market runs even where their migration isn't applied yet
  if (!GAMES_OPEN) return;
  const upTo = ctx.now.completed;
  const { data: holds, error } = await db().from("market_control").select("instrument_id, from_day, to_day").eq("user_id", book.acc.user_id).lte("from_day", upTo);
  if (error) throw error;
  if (!holds?.length) return;
  const { data: last, error: e2 } = await db().from("market_ledger").select("day").eq("user_id", book.acc.user_id).eq("kind", "board_fee").order("day", { ascending: false }).limit(1);
  if (e2) throw e2;
  const paid = last?.[0]?.day ?? 0;
  const spans = holds.map((h) => ({ id: h.instrument_id, from: Math.max(h.from_day, paid + 1), to: Math.min(h.to_day == null ? upTo : h.to_day - 1, upTo) })).filter((x) => x.from <= x.to);
  if (!spans.length) return;
  const ids = [...new Set(spans.map((x) => x.id))];
  const [fl, px] = await Promise.all([floats(ids, ctx), dailyPrices(ids, Math.min(...spans.map((x) => x.from)), upTo)]);
  for (const id of ids) {
    let fee = 0, first = Infinity, lastDay = 0;
    for (const x of spans.filter((y) => y.id === id)) for (let d = x.from; d <= x.to; d++) {
      const c = px.get(`${id}:${d}`)?.c;
      if (c == null || !fl.get(id)) continue;
      fee += BOARD_FEE * fl.get(id)! * c;
      first = Math.min(first, d);
      lastDay = Math.max(lastDay, d);
    }
    if (fee < 1) continue;
    book.acc.fund += Math.round(fee);
    book.ledger.push({ day: upTo, kind: "board_fee", amount: Math.round(fee), note: `Board fees for controlling ${code(ctx, id)}, Day ${first}${lastDay > first ? `–${lastDay}` : ""}` });
  }
}

export type TakeoverRow = {
  id: number; code: string; name: string; sector: string; float: number; min: number; price: number | null;
  controller: string | null; top: number; challenger: number; mine: number;
};
/** Every listed company's float, who controls it and the stakes around it, plus each member's fund value and board fees so far. */
export async function takeovers(userId: string) {
  const { book, ctx } = await mutate(userId);
  const listed = [...ctx.inst.values()].filter((i) => i.first_day <= Math.max(ctx.now.day, 1));
  const [fl, live, pos, ctl, fees, funds] = await Promise.all([
    floats(listed.map((i) => i.id), ctx),
    livePrices(ctx.now),
    db().from("market_positions").select("instrument_id, user_id, qty").eq("product", "HOLD"),
    db().from("market_control").select("instrument_id, user_id").is("to_day", null),
    db().from("market_ledger").select("user_id, amount").eq("kind", "board_fee"),
    db().from("market_accounts").select("user_id, fund"),
  ]);
  for (const r of [pos, ctl, fees, funds]) if (r.error) throw r.error;
  const mine = delivery(book);
  const holders = new Map<number, { user_id: string; qty: number }[]>();
  for (const p of pos.data ?? []) holders.set(p.instrument_id, [...(holders.get(p.instrument_id) ?? []), p]);
  const boss = new Map((ctl.data ?? []).map((c) => [c.instrument_id, c.user_id]));
  const rows: TakeoverRow[] = listed.filter((i) => fl.has(i.id)).map((i) => {
    const hs = (holders.get(i.id) ?? []).sort((a, b) => b.qty - a.qty);
    const controller = boss.get(i.id) ?? null;
    const top = controller ? hs.find((h) => h.user_id === controller)?.qty ?? 0 : 0;
    const challenger = hs.find((h) => h.user_id !== controller)?.qty ?? 0;
    return { id: i.id, code: i.code, name: i.name, sector: i.sector, float: fl.get(i.id)!, min: controlMin(fl.get(i.id)!), price: live?.of(i.id) ?? null, controller, top, challenger, mine: mine.get(i.id) ?? 0 };
  });
  const earned = new Map<string, number>();
  for (const f of fees.data ?? []) earned.set(f.user_id, (earned.get(f.user_id) ?? 0) + Number(f.amount));
  // fund value: cash left in the fund plus takeover stakes at today's price (others' accounts aren't caught up, close enough for a ranking)
  const worth = new Map((funds.data ?? []).map((a) => [a.user_id, Number(a.fund)]));
  for (const p of pos.data ?? []) worth.set(p.user_id, (worth.get(p.user_id) ?? 0) + p.qty * (live?.of(p.instrument_id) ?? 0));
  worth.set(userId, book.acc.fund + [...mine].reduce((t, [id, q]) => t + q * (live?.of(id) ?? 0), 0));
  return { rows, earned, worth, fund: fundAvailable(book, ctx), now: ctx.now };
}

// ---------------------------------------------------------------- prices for past days
type DayPrice = { o: number; c: number };
async function dailyPrices(ids: number[], from: number, to: number) {
  const map = new Map<string, DayPrice>();
  if (!ids.length || to < from) return map;
  for (let off = 0; ; off += 1000) {
    const { data, error } = await db().from("market_daily").select("instrument_id, day, o, c")
      .in("instrument_id", ids).gte("day", from).lte("day", to).order("day").order("instrument_id").range(off, off + 999);
    if (error) throw error;
    for (const r of data ?? []) map.set(`${r.instrument_id}:${r.day}`, { o: r.o, c: r.c });
    if ((data?.length ?? 0) < 1000) break;
  }
  return map;
}
async function listingOpens(ids: number[], ctx: Ctx) {
  const want = ids.map((id) => ctx.inst.get(id)).filter((i): i is Instrument => !!i);
  const out = new Map<number, number>();
  await Promise.all(want.map(async (i) => {
    const { data } = await db().from("market_daily").select("o").eq("instrument_id", i.id).eq("day", i.first_day).maybeSingle();
    if (data) out.set(i.id, data.o);
  }));
  return out;
}

// ---------------------------------------------------------------- the moves
function fill(book: Book, ctx: Ctx, o: Order, px: number, minute: number, reason: string | null = null) {
  const value = px * o.qty;
  const ch = equityCharges(ctx.charges, o.product, o.side, value).total;
  const p = book.pos(o.instrument_id, o.product) ?? { instrument_id: o.instrument_id, product: o.product, qty: 0, avg_price: 0 };
  let cash: number, pnl: number | null = null, opened = o.qty;
  if (o.product === "MIS") {
    // intraday is margin: only the profit or loss on shares closed (long or short) moves cash
    const m = misFill({ qty: p.qty, avg: p.avg_price }, o.side, o.qty, px);
    book.setPos({ ...p, qty: m.qty, avg_price: m.avg });
    cash = m.pnl - ch;
    pnl = m.closed ? Math.round(m.pnl) : null;
    opened = m.opened;
  } else if (o.side === "buy") {
    cash = -(value + ch);
    book.setPos({ ...p, qty: p.qty + o.qty, avg_price: (p.avg_price * p.qty + value) / (p.qty + o.qty) });
  } else {
    if (p.qty < o.qty) throw new Error(`Not enough ${code(ctx, o.instrument_id)} to sell.`);
    cash = value - ch;
    pnl = Math.round((px - p.avg_price) * o.qty);
    opened = 0;
    book.setPos({ ...p, qty: p.qty - o.qty });
  }
  const hold = o.product === "HOLD"; // takeover shares are paid from and into the fund, never the trading cash
  if (hold) book.acc.fund += Math.round(cash);
  else book.acc.cash += Math.round(cash);
  Object.assign(o, { status: "filled", fill_price: px, filled_minute: minute, charges: ch, reason: reason ?? o.reason, pnl });
  book.touch(o);
  // a stop or target can only exit what is still there (sells guard the long side, buys the short side):
  // after a partial exit it shrinks to what's left, and it goes once the position is gone
  const left = book.pos(o.instrument_id, o.product)?.qty ?? 0;
  for (const x of book.open) {
    if (x.status !== "open" || !protective(x) || x.instrument_id !== o.instrument_id || x.product !== o.product) continue;
    const room = Math.max(0, x.side === "sell" ? left : -left);
    if (x.qty <= room) continue;
    if (room) { x.qty = room; book.touch(x); }
    else cancel(book, x, "position closed");
  }
  // bracket: the entry's stop-loss and target go live for the shares it just opened
  if (opened > 0 && (o.stop_price || o.target_price)) {
    const exit: Side = o.side === "buy" ? "sell" : "buy";
    for (const [type, L] of [["stop", o.stop_price], ["target", o.target_price]] as const) {
      if (!L) continue;
      book.open.push(book.newOrder({
        instrument_id: o.instrument_id, side: exit, product: o.product, type, qty: opened, limit_price: L, trail: type === "stop" ? o.trail ?? null : null,
        status: "open", day: o.day, minute, fill_price: null, filled_minute: null, charges: null, reason: null,
      }));
    }
  }
  const verb = o.side === "buy" ? (p.qty < 0 ? "Bought back" : "Bought") : o.product === "MIS" && p.qty <= 0 ? "Sold short" : "Sold";
  const why = reason === "square_off" ? " (auto square-off)" : reason === "liquidation" ? " (liquidation)" : "";
  book.ledger.push({
    day: o.day, kind: hold ? "takeover" : "trade", amount: Math.round(cash),
    note: `${verb} ${fmtQty(o.qty)} ${code(ctx, o.instrument_id)} at ₹${fmtPrice(px)} ${o.product === "MIS" ? "intraday" : hold ? "with the takeover fund" : "delivery"}${why}`,
    ...(o.id ? { order_id: o.id } : { order_ref: o.ref }),
  });
}

/** Closes a whole position at the market: sells a long, buys back a short. */
const systemOrder = (book: Book, p: Position, day: number, minute: number, reason: string) =>
  book.newOrder({ instrument_id: p.instrument_id, side: p.qty > 0 ? "sell" : "buy", product: p.product, type: "market", qty: Math.abs(p.qty), limit_price: null, status: "open", day, minute, fill_price: null, filled_minute: null, charges: null, reason });

/** Fill open limit orders of `day` whose price was touched before `upTo`, in the order they happened. */
async function processOrders(book: Book, ctx: Ctx, day: number, upTo: number) {
  const seen = new Set<Order>();
  // bracket legs created by a fill here are scanned in a further round, from the minute they were placed
  for (;;) {
    const mine = book.open.filter((o) => o.status === "open" && !seen.has(o) && (o.day === day || (protective(o) && o.day < day)));
    if (!mine.length) return;
    const d = await loadDay(day);
    const hits: { o: Order; m: number; px: number }[] = [];
    for (const o of mine) {
      seen.add(o);
      let L = o.limit_price!;
      const stop = Math.min(upTo, o.product === "MIS" ? SQUARE_OFF_MINUTE : DAY_MINUTES);
      // scan the path in 0.1-minute steps; at a bar boundary the price can jump, and then fills at the jump price
      // a protective order carried over from an earlier day is checked from the open, so a gap fills at the open price
      const from = o.day === day ? o.minute : -0.1;
      let last = from;
      for (let k = Math.floor(from * 10) + 1, prev = from; k / 10 <= stop + 1e-9; k++) {
        const m = k / 10, px = priceAt(d, o.instrument_id - 1, m);
        if (px == null) break;
        if (triggered(o.type, o.side, L, px)) {
          // a stop exits at the market once triggered (and pays for its size); a limit or target fills at its price, or better on a jump
          hits.push({ o, m, px: o.type === "stop" ? slip(px, o.qty, o.side, ctx.adv[o.instrument_id]) : Math.floor(m / 5) !== Math.floor(prev / 5) ? px : L });
          break;
        }
        if (o.trail) L = trailed(o.side, L, px, o.trail);
        prev = last = m;
      }
      if (L !== o.limit_price) {
        // a trailing stop moved: save its new level and how far it has been checked, so a later visit
        // doesn't hold an earlier dip against the higher stop
        Object.assign(o, { limit_price: L, day, minute: last });
        book.touch(o);
      }
    }
    for (const h of hits.sort((a, b) => a.m - b.m)) if (h.o.status === "open") fill(book, ctx, h.o, h.px, h.m); // an earlier fill may have closed it
  }
}

async function squareOff(book: Book, ctx: Ctx, day: number, minute: number) {
  const mis = [...book.positions.values()].filter((p) => p.product === "MIS");
  if (!mis.length) return;
  for (const o of book.open) if (o.status === "open" && o.product === "MIS" && o.day === day) cancel(book, o, "expired");
  const d = await loadDay(day);
  const fee = squareOffFee(ctx.charges);
  for (const p of mis) {
    const o = systemOrder(book, p, day, minute, "square_off");
    fill(book, ctx, o, slip(priceAt(d, p.instrument_id - 1, minute)!, o.qty, o.side, ctx.adv[p.instrument_id]), minute, "square_off");
    o.charges = (o.charges ?? 0) + fee;
    book.acc.cash -= fee;
    book.ledger.push({ day, kind: "charges", amount: -fee, note: `Auto square-off fee for ${code(ctx, p.instrument_id)}`, order_ref: o.ref });
  }
}

function cancel(book: Book, o: Order, reason: string) {
  Object.assign(o, { status: "cancelled", reason });
  book.touch(o);
}

/** Demergers: parent holders receive child shares at the real ratio; the cost is split between the two. */
function startOfDay(book: Book, ctx: Ctx, day: number, prices: Map<string, DayPrice>, opens: Map<number, number>) {
  // IPO listing: allotted shares arrive before the open, at the issue price
  for (const a of book.apps.values()) {
    const ipo = ctx.ipos.get(a.instrument_id);
    if (a.status !== "allotted" || !ipo || ipo.listing_day !== day) continue;
    const qty = (a.allotted_lots ?? 0) * ipo.lot;
    const held = book.pos(a.instrument_id, "CNC");
    const q = (held?.qty ?? 0) + qty;
    book.setPos({ instrument_id: a.instrument_id, product: "CNC", qty: q, avg_price: ((held?.avg_price ?? 0) * (held?.qty ?? 0) + qty * ipo.issue_price) / q });
    book.setApp({ ...a, status: "listed" });
    book.ledger.push({ day, kind: "ipo", amount: 0, note: `IPO: ${fmtQty(qty)} ${code(ctx, a.instrument_id)} added to your holdings at ₹${fmtPrice(ipo.issue_price)}` });
  }
  for (const a of ctx.actions.filter((x) => x.day === day)) for (const kind of ["CNC", "HOLD"] as const) {
    const parent = book.pos(a.parent_id, kind);
    if (!parent) continue;
    const child = ctx.inst.get(a.child_id)!;
    const childRef = child.first_day < day ? prices.get(`${a.child_id}:${day - 1}`)?.c : opens.get(a.child_id);
    const parentPrev = prices.get(`${a.parent_id}:${day - 1}`)?.c;
    if (!childRef || !parentPrev) continue;
    const exact = parent.qty * a.ratio;
    const whole = Math.floor(exact + 1e-9);
    const share = Math.min(0.9, (a.ratio * childRef) / parentPrev);
    const cashForFraction = Math.round((exact - whole) * childRef);
    const held = book.pos(a.child_id, kind);
    const childCost = parent.avg_price * parent.qty * share;
    if (whole > 0) {
      const q = (held?.qty ?? 0) + whole;
      book.setPos({ instrument_id: a.child_id, product: kind, qty: q, avg_price: ((held?.avg_price ?? 0) * (held?.qty ?? 0) + childCost) / q });
    }
    book.setPos({ ...parent, avg_price: parent.avg_price * (1 - share) });
    if (kind === "HOLD") book.acc.fund += cashForFraction;
    else book.acc.cash += cashForFraction;
    book.ledger.push({
      day, kind: kind === "HOLD" ? "takeover" : "demerger", amount: cashForFraction,
      note: `Demerger: ${fmtQty(whole)} ${child.code} for your ${fmtQty(parent.qty)} ${code(ctx, a.parent_id)}${cashForFraction ? `, plus ${inr(cashForFraction)} for the fraction` : ""}${child.first_day > day ? ". It starts trading later." : ""}`,
    });
  }
}

/** After the last subscription day: the draw's result lands, and money for lots not allotted comes back. */
function allotAtClose(book: Book, ctx: Ctx, day: number) {
  for (const a of book.apps.values()) {
    const ipo = ctx.ipos.get(a.instrument_id);
    if (a.status !== "applied" || !ipo || ipo.close_day !== day) continue;
    const won = Math.min(a.lots, a.allotted_lots ?? 0);
    const refund = a.amount - Math.round((a.amount / a.lots) * won);
    book.acc.cash += refund;
    book.setApp({ ...a, allotted_lots: won, status: won > 0 ? "allotted" : "not_allotted" });
    book.ledger.push({
      day, kind: "ipo", amount: refund,
      note: won > 0
        ? `IPO allotment: ${won} lot${won > 1 ? "s" : ""} of ${code(ctx, a.instrument_id)}${refund ? ", the rest refunded" : ""}`
        : `IPO: not allotted in ${code(ctx, a.instrument_id)}, money refunded`,
    });
  }
}

/** Trading net worth after loans (the takeover fund is kept apart). Shares not trading yet count at their first listing price; IPO money counts at cost. */
export function netWorth(book: Book, priceOf: (id: number) => number | null | undefined, opens: Map<number, number>, fo = 0) {
  let nw = book.acc.cash - book.acc.loan + book.ipoHeld() + fo;
  for (const p of book.positions.values()) {
    if (p.product === "HOLD") continue;
    const px = priceOf(p.instrument_id) ?? opens.get(p.instrument_id) ?? p.avg_price;
    nw += p.product === "MIS" ? (px - p.avg_price) * p.qty : px * p.qty;
  }
  return Math.round(nw);
}

async function advance(book: Book, ctx: Ctx) {
  const { now } = ctx;
  const acc = book.acc;
  const target = now.completed;
  const liveDay = now.status === "open" ? now.day : null;
  const firstNew = Math.min(acc.settled_day, acc.opened_day) + 1;
  if (target < firstNew && liveDay == null) return markFo(book, ctx); // nothing to catch up, but open F&O still needs a value

  // everything that could be held while catching up: current positions plus demerger children
  const ids = new Set([...book.positions.values()].map((p) => p.instrument_id));
  for (const a of ctx.actions) if (ids.has(a.parent_id) && a.day >= firstNew) ids.add(a.child_id);
  for (const o of book.open) ids.add(o.instrument_id);
  const idle = ids.size === 0 && acc.loan === 0;
  const prices = idle ? new Map<string, DayPrice>() : await dailyPrices([...ids], firstNew - 1, Math.max(target, liveDay ?? 0));
  const opens = idle ? new Map<number, number>() : await listingOpens([...ids].filter((id) => ctx.inst.get(id)!.first_day > firstNew - 1), ctx);
  const cuts = new Map<number, number>();
  if (!idle && target >= acc.settled_day + 1) {
    const { data } = await db().from("market_day_log").select("day, end_minute").gte("day", acc.settled_day + 1).lte("day", target).lt("end_minute", DAY_MINUTES);
    for (const r of data ?? []) cuts.set(r.day, Number(r.end_minute));
  }

  const foUs = [...new Set([...book.fo.values()].map((p) => parseKey(p.contract)!.u))];
  const pr = foUs.length ? await foPricer(foUs, Math.min(acc.settled_day + 1, liveDay ?? Infinity) - 25, target) : null;

  for (let d = acc.settled_day + 1; d <= target; d++) {
    if (d > acc.opened_day) {
      startOfDay(book, ctx, d, prices, opens);
      acc.opened_day = d;
    }
    const end = cuts.get(d) ?? DAY_MINUTES;
    await processOrders(book, ctx, d, end);
    await squareOff(book, ctx, d, Math.min(SQUARE_OFF_MINUTE, end));
    for (const o of book.open) if (o.status === "open" && o.day <= d && !protective(o)) cancel(book, o, "expired");
    allotAtClose(book, ctx, d);
    if (acc.loan > 0) {
      const interest = Math.round((acc.loan * ctx.rules.loan_rate_pct) / 100);
      acc.loan += interest;
      book.ledger.push({ day: d, kind: "interest", amount: 0, loan_change: interest, note: `Loan interest ${ctx.rules.loan_rate_pct}%` });
    }
    if (pr) settleFo(book, ctx, pr, d);
    const close = (id: number) => prices.get(`${id}:${d}`)?.c;
    let nw = netWorth(book, close, opens, (pr ? foValueAtClose(book, pr, d) : 0) + stakeValue(book, d));
    const trading = [...book.positions.values()].filter((p) => p.product !== "HOLD");
    if (nw <= 0 && (trading.length > 0 || book.fo.size > 0 || acc.loan > 0) && acc.liquidated_day == null) {
      for (const p of trading) {
        const px = close(p.instrument_id);
        if (px == null) continue; // not trading yet
        fill(book, ctx, systemOrder(book, p, d, DAY_MINUTES, "liquidation"), px, DAY_MINUTES, "liquidation");
      }
      if (pr) closeAllFo(book, ctx, pr, d);
      const pay = Math.max(0, Math.min(acc.cash, acc.loan));
      if (pay) {
        acc.cash -= pay;
        acc.loan -= pay;
        book.ledger.push({ day: d, kind: "repay", amount: -pay, loan_change: -pay, note: "Loan repaid from liquidation" });
      }
      acc.liquidated_day = d;
      nw = netWorth(book, close, opens, (pr ? foValueAtClose(book, pr, d) : 0) + stakeValue(book, d));
    }
    book.snaps.push({ day: d, net_worth: nw });
    acc.settled_day = d;
  }

  if (liveDay != null) {
    if (liveDay > acc.opened_day) {
      startOfDay(book, ctx, liveDay, prices, opens);
      acc.opened_day = liveDay;
    }
    await processOrders(book, ctx, liveDay, now.minute);
    if (now.minute >= SQUARE_OFF_MINUTE) await squareOff(book, ctx, liveDay, SQUARE_OFF_MINUTE);
  }
  await markFo(book, ctx, pr ?? undefined);
}

// ---------------------------------------------------------------- what members can do
export function available(book: Book, ctx: Ctx) {
  const lev = ctx.rules.mis_leverage;
  let blocked = 0;
  for (const p of book.positions.values()) if (p.product === "MIS") blocked += (Math.abs(p.qty) * p.avg_price) / lev;
  const pend = new Map<string, number>();
  for (const o of book.open) {
    if (o.status !== "open" || protective(o) || o.product === "HOLD") continue;
    const value = o.limit_price! * o.qty;
    if (o.product === "CNC") {
      if (o.side === "buy") blocked += value + equityCharges(ctx.charges, "CNC", "buy", value).total;
      continue;
    }
    // intraday: margin for whatever would open a long or a short, after the same-side orders before it
    const n = misOpening(book, o.instrument_id, o.side, o.qty, pend);
    if (n) blocked += (o.limit_price! * n) / lev + equityCharges(ctx.charges, "MIS", o.side, value).total;
  }
  return Math.floor(book.acc.cash - blocked - book.foMargin + book.foLoss);
}

/** Shares of an intraday order that open a position rather than close one, counting pending orders on the same side
 *  as already filled (so stacked orders can't open a short, or a long, without margin). Adds this order to `pend`. */
function misOpening(book: Book, id: number, side: Side, qty: number, pend = new Map<string, number>()) {
  const k = `${id}:${side}`, before = pend.get(k) ?? 0;
  pend.set(k, before + qty);
  const held = book.pos(id, "MIS")?.qty ?? 0;
  return opening(side === "sell" ? held - before : held + before, side, qty);
}
const pendingMis = (book: Book, id: number, side: Side) => new Map([[`${id}:${side}`,
  book.open.filter((o) => o.status === "open" && !protective(o) && o.product === "MIS" && o.instrument_id === id && o.side === side).reduce((s, o) => s + o.qty, 0)]]);

/** Takeover fund not tied up in open takeover buy orders. */
export function fundAvailable(book: Book, ctx: Ctx) {
  let blocked = 0;
  for (const o of book.open) {
    if (o.status !== "open" || o.side !== "buy" || o.product !== "HOLD") continue;
    const value = o.limit_price! * o.qty;
    blocked += value + equityCharges(ctx.charges, "HOLD", "buy", value).total;
  }
  return Math.floor(book.acc.fund - blocked);
}

export function closedMessage(now: MarketNow) {
  if (now.status === "unstarted") return "The market hasn't started yet.";
  if (now.status === "pre") return "The market opens soon.";
  if (now.status === "paused") return "An admin has paused the market.";
  if (now.status === "ended") return "The replay has finished.";
  const at = now.nextChange ? new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }).format(now.nextChange) : "09:00";
  return `The market is closed. Day ${now.day + 1} opens at ${at} IST.`;
}

export type OrderInput = {
  instrument_id: number; side: Side; product: Product; type: OrderType; qty: number; limit_price: number | null;
  /** a stop (or an entry's bracket stop) that trails the price at its starting gap */
  trailing?: boolean;
  /** bracket: a stop-loss and target that go live when this entry fills */
  stop_price?: number | null; target_price?: number | null;
};

export async function placeOrder(userId: string, input: OrderInput) {
  const { result } = await mutate(userId, async (book, ctx) => {
    const { now } = ctx;
    if (now.status !== "open" || now.minute >= DAY_MINUTES) throw new Error(closedMessage(now));
    const inst = ctx.inst.get(input.instrument_id);
    if (!inst) throw new Error("That stock doesn't exist.");
    const px = priceAt(await loadDay(now.day), inst.id - 1, now.minute);
    if (px == null) throw new Error(`${inst.code} isn't trading yet.`);
    const { side, product, type, qty } = input;
    if (!Number.isInteger(qty) || qty < 1 || qty > 1_000_000) throw new Error("Quantity must be a whole number of shares.");
    const held = book.pos(inst.id, product)?.qty ?? 0;
    const where = product === "MIS" ? "intraday" : "in delivery";
    const okPrice = (L: number | null | undefined, name: string) => {
      if (!L || !Number.isInteger(L) || L <= 0) throw new Error(`Enter a ${name} price.`);
      return L;
    };
    let L: number | null = null;

    if (type === "stop" || type === "target") {
      // a sell guards a long; a buy guards an intraday short
      if (product === "HOLD") throw new Error("Stop-loss and target aren't available for takeover stakes.");
      if (side === "buy" && product !== "MIS") throw new Error("A buy stop-loss or target covers an intraday short. Choose Intraday.");
      L = okPrice(input.limit_price, type === "stop" ? "stop-loss" : "target");
      const below = side === "sell" ? type === "stop" : type === "target";
      if (below ? L >= px : L <= px) throw new Error(`A ${type === "stop" ? "stop-loss" : "target"} here must be ${below ? "below" : "above"} the current price.`);
      if (Math.abs(L / px - 1) > 0.3) throw new Error("Keep it within 30% of the current price.");
      const guarding = Math.max(0, side === "sell" ? held : -held);
      if (qty > guarding) {
        throw new Error(guarding ? `You ${side === "sell" ? "hold" : "are short"} ${fmtQty(guarding)} ${inst.code} ${where}.`
          : side === "sell" ? `You don't hold any ${inst.code} ${where} to protect.` : `You aren't short ${inst.code} intraday.`);
      }
      const trail = type === "stop" && input.trailing ? Math.abs(px - L) : null;
      book.open.push(book.newOrder({ instrument_id: inst.id, side, product, type, qty, limit_price: L, trail, status: "open", day: now.day, minute: now.minute, fill_price: null, filled_minute: null, charges: null, reason: null }));
      const act = side === "sell" ? "sell" : "buy back";
      const when = type === "stop" ? (side === "sell" ? "if it falls to" : "if it rises to") : side === "sell" ? "when it reaches" : "when it falls to";
      const trails = trail ? ` It trails ₹${fmtPrice(trail)} ${side === "sell" ? "below the price as it rises" : "above the price as it falls"}.` : "";
      return `${type === "stop" ? "Stop-loss" : "Target"} set: ${act} ${fmtQty(qty)} ${inst.code} ${when} ₹${fmtPrice(L)}.${trails} It stays until it triggers or you cancel it.`;
    }

    if (type === "limit") {
      L = okPrice(input.limit_price, "limit");
      if (Math.abs(L / px - 1) > 0.2) throw new Error("The limit price must be within 20% of the current price.");
    }
    const marketable = type === "market" || (side === "buy" ? px <= L! : px >= L!);
    // a market order pays for its size; a marketable limit too, but never past its limit
    const slipped = slip(px, qty, side, ctx.adv[inst.id]);
    const fillPx = !marketable ? null : type === "market" ? slipped : side === "buy" ? Math.min(slipped, L!) : Math.max(slipped, L!);
    const ref = fillPx ?? L!;

    // what this order opens: delivery and takeover buys open and their sells close; intraday can open either way
    const opens = product === "MIS" ? misOpening(book, inst.id, side, qty, pendingMis(book, inst.id, side)) : side === "buy" ? qty : 0;
    if (product === "MIS" && opens && now.minute >= SQUARE_OFF_MINUTE) throw new Error("New intraday positions stop at 15:20. You can still close what you have.");
    if (side === "sell" && product !== "MIS") {
      const selling = book.open.filter((o) => o.status === "open" && o.side === "sell" && !protective(o) && o.instrument_id === inst.id && o.product === product).reduce((s, o) => s + o.qty, 0);
      const can = held - selling;
      if (qty > can) {
        throw new Error(can > 0
          ? `You can sell up to ${fmtQty(can)} ${inst.code} ${product === "CNC" ? "from your holdings" : "from your takeover stake"}.`
          : product === "HOLD" ? `Your takeover fund holds no ${inst.code}.`
          : `You don't hold any ${inst.code} to sell. Short selling is intraday only: choose Intraday.`);
      }
    }
    if (opens) {
      const value = ref * opens;
      const ch = equityCharges(ctx.charges, product, side, ref * qty).total;
      const need = (product === "MIS" ? Math.ceil(value / ctx.rules.mis_leverage) : value) + ch;
      const avail = product === "HOLD" ? fundAvailable(book, ctx) : available(book, ctx);
      if (need > avail) throw new Error(`Not enough money${product === "HOLD" ? " in your takeover fund" : ""}. This order needs ${inr(need)} and you have ${inr(Math.max(0, avail))} available.`);
    }

    // bracket: checked against the entry price now, placed when the entry fills
    const sp = input.stop_price || null, tp = input.target_price || null;
    if (sp || tp) {
      if (!opens || product === "HOLD") throw new Error("A stop-loss and target go with an order that opens a position.");
      const long = side === "buy";
      for (const [lvl, name, below] of [[sp, "stop-loss", long], [tp, "target", !long]] as const) {
        if (!lvl) continue;
        okPrice(lvl, name);
        if (below ? lvl >= ref : lvl <= ref) throw new Error(`The ${name} must be ${below ? "below" : "above"} the entry price, ₹${fmtPrice(ref)}.`);
        if (Math.abs(lvl / ref - 1) > 0.3) throw new Error(`Keep the ${name} within 30% of the entry price.`);
      }
    }
    const trail = sp && input.trailing ? Math.abs(ref - sp) : null;
    const legs = [sp && `stop-loss at ₹${fmtPrice(sp)}${trail ? ", trailing" : ""}`, tp && `target at ₹${fmtPrice(tp)}`].filter(Boolean).join(" and ");

    const o = book.newOrder({ instrument_id: inst.id, side, product, type, qty, limit_price: L, stop_price: sp, target_price: tp, trail, status: "open", day: now.day, minute: now.minute, fill_price: null, filled_minute: null, charges: null, reason: null });
    if (fillPx != null) {
      fill(book, ctx, o, fillPx, now.minute);
      const verb = side === "buy" ? (held < 0 ? "Bought back" : "Bought") : product === "MIS" && opens ? "Sold short" : "Sold";
      const cost = Math.abs(fillPx - px);
      return `${verb} ${fmtQty(qty)} ${inst.code} at ₹${fmtPrice(fillPx)}.`
        + (cost ? ` That's ₹${fmtPrice(cost)} a share ${side === "buy" ? "above" : "below"} the last price: the cost of filling at once, bigger for bigger orders.` : "")
        + (legs ? ` ${legs[0].toUpperCase()}${legs.slice(1)} set.` : "");
    }
    book.open.push(o);
    return `Order placed: ${side} ${fmtQty(qty)} ${inst.code} at ₹${fmtPrice(L!)} or better. It expires at today's close.${legs ? ` When it fills, its ${legs} go live.` : ""}`;
  });
  return result;
}

export async function cancelOrder(userId: string, orderId: number) {
  const { result } = await mutate(userId, (book) => {
    const o = book.open.find((x) => x.id === orderId);
    if (!o || o.status !== "open") return "That order already filled or closed.";
    cancel(book, o, "cancelled");
    return "Order cancelled.";
  });
  return result;
}

export async function borrow(userId: string, amount: number) {
  const { result } = await mutate(userId, (book, ctx) => {
    if (!Number.isInteger(amount) || amount <= 0) throw new Error("Enter an amount to borrow.");
    const room = ctx.rules.loan_limit - book.acc.loan;
    if (amount > room) throw new Error(`You can borrow up to ${inr(Math.max(0, room))} more.`);
    book.acc.cash += amount;
    book.acc.loan += amount;
    book.ledger.push({ day: ctx.now.day, kind: "borrow", amount, loan_change: amount, note: "Loan taken" });
    return `Borrowed ${inr(amount)}. Interest is ${ctx.rules.loan_rate_pct}% per trading day, compounding.`;
  });
  return result;
}

export async function repay(userId: string, amount: number) {
  const { result } = await mutate(userId, (book, ctx) => {
    if (!Number.isInteger(amount) || amount <= 0) throw new Error("Enter an amount to repay.");
    const pay = Math.min(amount, book.acc.loan);
    if (pay > available(book, ctx)) throw new Error(`You only have ${inr(Math.max(0, available(book, ctx)))} available.`);
    book.acc.cash -= pay;
    book.acc.loan -= pay;
    book.ledger.push({ day: ctx.now.day, kind: "repay", amount: -pay, loan_change: -pay, note: "Loan repaid" });
    return book.acc.loan ? `Repaid ${inr(pay)}. ${inr(book.acc.loan)} still owed.` : "Loan fully repaid.";
  });
  return result;
}

export async function resetAccount(userId: string) {
  // a fund follows its manager's net worth, so a reset would move every investor's money
  const { data: fund } = await db().from("market_funds").select("id, market_fund_stakes(user_id)").eq("manager_id", userId).maybeSingle();
  if (fund?.market_fund_stakes.length) throw new Error("This member runs a fund with investors in it, so their portfolio can't be reset.");
  if (fund) await db().from("market_funds").delete().eq("id", fund.id);
  await db().from("market_fund_stakes").delete().eq("user_id", userId); // a reset wipes fund holdings with everything else
  await mutate(userId, (book, ctx) => {
    for (const o of book.open) if (o.status === "open") cancel(book, o, "cancelled");
    for (const a of book.apps.values()) book.setApp({ ...a, status: "cancelled" });
    book.positions.clear();
    book.fo.clear();
    book.ledger.push({ day: ctx.now.completed, kind: "reset", amount: ctx.rules.starting_cash - book.acc.cash, loan_change: -book.acc.loan, note: "Portfolio reset by an admin" });
    Object.assign(book.acc, { cash: ctx.rules.starting_cash, fund: FUND_START, loan: 0, resets: book.acc.resets + 1, reset_day: ctx.now.completed, liquidated_day: null });
  });
}

/** Current price of everything, from the day being played (or the last close when the market is shut). */
export async function livePrices(now: MarketNow) {
  if (now.day < 1) return null;
  const d = await loadDay(now.day);
  return { d, minute: now.minute, of: (id: number) => priceAt(d, id - 1, now.minute) };
}

/** Everything the portfolio page needs, after catching up. */
export async function portfolio(userId: string) {
  const { book, ctx } = await mutate(userId);
  const live = await livePrices(ctx.now);
  const pending = [...book.positions.values()].filter((p) => !live?.of(p.instrument_id)).map((p) => p.instrument_id);
  const opens = await listingOpens(pending, ctx);
  const nw = netWorth(book, (id) => live?.of(id), opens, book.foNow + book.fundNow);
  return { book, ctx, live, opens, netWorth: nw, available: available(book, ctx) };
}

/** Everyone's net worth now, and the change since the week and the month began (IST), after catching all accounts up. */
export async function leaderboard() {
  const ctx = await context();
  await syncDayLog(ctx.clock, ctx.now);
  const { data: accounts } = await db().from("market_accounts").select("user_id");
  const books: Book[] = [];
  const queue = [...(accounts ?? [])];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let a; (a = queue.shift()); ) books.push((await mutate(a.user_id, undefined, ctx)).book);
  }));
  const live = await livePrices(ctx.now);
  const pending = new Set<number>();
  for (const b of books) for (const p of b.positions.values()) if (!live?.of(p.instrument_id)) pending.add(p.instrument_id);
  const opens = await listingOpens([...pending], ctx);

  const ist = new Date(clockMs() + 330 * 60_000);
  const today = ist.toISOString().slice(0, 10);
  const weekStart = new Date(Date.parse(today) - ((ist.getUTCDay() + 6) % 7) * 86_400_000).toISOString().slice(0, 10);
  const monthStart = today.slice(0, 8) + "01";
  const baseDay = async (before: string) => {
    const { data } = await db().from("market_day_log").select("day").lt("played_on", before).order("day", { ascending: false }).limit(1);
    return data?.[0]?.day ?? 0;
  };
  const [wDay, mDay] = await Promise.all([baseDay(weekStart), baseDay(monthStart)]);
  const { data: snaps } = await db().from("market_snapshots").select("user_id, day, net_worth").in("day", [wDay, mDay].filter((d) => d > 0));
  const snap = (u: string, d: number) => snaps?.find((s) => s.user_id === u && s.day === d)?.net_worth;
  const base = (b: Book, d: number) => {
    const s = snap(b.acc.user_id, d);
    // after a reset, or for accounts opened later, the period starts from the starting cash
    return s == null || (b.acc.reset_day != null && b.acc.reset_day > d) ? ctx.rules.starting_cash : Number(s);
  };
  return {
    now: ctx.now,
    startingCash: ctx.rules.starting_cash,
    rows: books.map((b) => {
      const nw = netWorth(b, (id) => live?.of(id), opens, b.foNow + b.fundNow);
      return { user_id: b.acc.user_id, netWorth: nw, week: nw - base(b, wDay), month: nw - base(b, mDay), weekBase: base(b, wDay), monthBase: base(b, mDay), resets: b.acc.resets, liquidated: b.acc.liquidated_day != null };
    }),
  };
}

// ---------------------------------------------------------------- futures and options
// No contract table: a contract's price is worked out from its underlying (Black-Scholes for options).
// Futures are marked to market at every close; whatever is open at expiry settles against the closing price.

export type FoPricer = { close: (u: number, d: number) => number | null; iv: (u: number, d: number) => number };

/** Daily closes of the underlyings for days from..to (finished days only, never the live one). */
export async function foPricer(us: number[], from: number, to: number): Promise<FoPricer> {
  const map = new Map<string, number>();
  from = Math.max(1, from);
  if (to >= from) {
    if (us.includes(INDEX)) {
      const { data, error } = await db().from("market_index_daily").select("day, c").gte("day", from).lte("day", to);
      if (error) throw error;
      for (const r of data ?? []) map.set(`${INDEX}:${r.day}`, Number(r.c));
    }
    const stocks = us.filter((u) => u !== INDEX);
    if (stocks.length) for (const [k, v] of await dailyPrices(stocks, from, to)) map.set(k, v.c);
  }
  // a stock that stopped trading keeps its last close for a few days
  const close = (u: number, d: number) => {
    for (let k = d; k >= Math.max(from, d - 10); k--) {
      const c = map.get(`${u}:${k}`);
      if (c != null) return c;
    }
    return null;
  };
  const iv = (u: number, d: number) => {
    const cs: number[] = [];
    for (let k = d - 21; k < d; k++) {
      const c = map.get(`${u}:${k}`);
      if (c != null) cs.push(c);
    }
    return ivFromCloses(cs);
  };
  return { close, iv };
}

export const spotAt = (d: DayData, u: number, minute: number) => (u === INDEX ? indexAt(d, minute) : priceAt(d, u - 1, minute));
/** The strike grid is fixed for the day from the previous close, so it doesn't shift while members trade. */
export const prevOf = (d: DayData, u: number) => (u === INDEX ? d.indexPrev : d.prevClose[u - 1] || priceAt(d, u - 1, 0));
const foCode = (ctx: Ctx, u: number) => (u === INDEX ? INDEX_CODE : code(ctx, u));
const label = (ctx: Ctx, c: Contract) => contractLabel(c, foCode(ctx, c.u));

function foRecord(book: Book, contract: string, side: Side, qty: number, lot: number, price: number, charges: number, day: number, minute: number, reason: string | null) {
  book.foTrades.push({ contract, side, qty, lot, price, charges, day, minute, reason });
}

/** At day d's close: futures settle the day's move in cash; whatever expires today settles at the close. */
function settleFo(book: Book, ctx: Ctx, pr: FoPricer, d: number) {
  let mtm = 0;
  for (const p of [...book.fo.values()]) {
    const c = parseKey(p.contract)!;
    const S = pr.close(c.u, d);
    if (S == null) continue;
    const expiring = c.expiry <= d;
    if (c.kind === "FUT") {
      const F = foPriceOf(c, S, d, DAY_MINUTES, 0);
      mtm += (F - p.mark) * p.qty;
      p.mark = F;
      if (expiring) {
        foRecord(book, p.contract, p.qty > 0 ? "sell" : "buy", Math.abs(p.qty), p.lot, F, 0, d, DAY_MINUTES, "expiry");
        book.fo.delete(p.contract);
      }
    } else if (expiring) {
      const v = Math.max(0, c.kind === "CE" ? S - c.strike! : c.strike! - S);
      const cash = v * p.qty;
      book.acc.cash += cash;
      foRecord(book, p.contract, p.qty > 0 ? "sell" : "buy", Math.abs(p.qty), p.lot, v, 0, d, DAY_MINUTES, "expiry");
      book.ledger.push({ day: d, kind: "fo", amount: cash, note: v ? `${label(ctx, c)} expired in the money at ₹${fmtPrice(v)}` : `${label(ctx, c)} expired worthless` });
      book.fo.delete(p.contract);
    }
  }
  if (mtm) {
    book.acc.cash += mtm;
    book.ledger.push({ day: d, kind: "fo", amount: mtm, note: "Futures settled to the close (mark-to-market)" });
  }
}

/** Open options at day d's close (futures were just settled, so they add nothing). */
function foValueAtClose(book: Book, pr: FoPricer, d: number) {
  let v = 0;
  for (const p of book.fo.values()) {
    const c = parseKey(p.contract)!;
    const S = pr.close(c.u, d);
    if (c.kind !== "FUT" && S != null) v += foPriceOf(c, S, d, DAY_MINUTES, pr.iv(c.u, d)) * p.qty;
  }
  return Math.round(v);
}

function closeAllFo(book: Book, ctx: Ctx, pr: FoPricer, d: number) {
  for (const p of [...book.fo.values()]) {
    const c = parseKey(p.contract)!;
    const S = pr.close(c.u, d);
    if (S == null) continue;
    const px = c.kind === "FUT" ? p.mark : foPriceOf(c, S, d, DAY_MINUTES, pr.iv(c.u, d));
    const cash = c.kind === "FUT" ? 0 : px * p.qty;
    book.acc.cash += cash;
    foRecord(book, p.contract, p.qty > 0 ? "sell" : "buy", Math.abs(p.qty), p.lot, px, 0, d, DAY_MINUTES, "liquidation");
    book.ledger.push({ day: d, kind: "fo", amount: cash, note: `Closed ${label(ctx, c)} (liquidation)` });
    book.fo.delete(p.contract);
  }
}

/** Live value and margin of open F&O, at the moment being played. */
async function markFo(book: Book, ctx: Ctx, pr?: FoPricer) {
  book.foMargin = book.foNow = book.foLoss = 0;
  const { now } = ctx;
  if (!book.fo.size || now.day < 1) return;
  const us = [...new Set([...book.fo.values()].map((p) => parseKey(p.contract)!.u))];
  pr ??= await foPricer(us, now.day - 25, now.completed);
  const d = await loadDay(now.day);
  for (const p of book.fo.values()) {
    const c = parseKey(p.contract)!;
    const S = spotAt(d, c.u, now.minute) ?? pr.close(c.u, now.day - 1);
    if (S == null) continue;
    const px = foPriceOf(c, S, now.day, now.minute, pr.iv(c.u, now.day));
    if (c.kind === "FUT") {
      const u = (px - p.mark) * p.qty;
      book.foNow += u;
      book.foLoss += Math.min(0, u);
    } else book.foNow += px * p.qty;
    book.foMargin += marginPerUnit(c, p.qty, S, px) * Math.abs(p.qty);
  }
  book.foMargin = Math.ceil(book.foMargin);
  book.foNow = Math.round(book.foNow);
  book.foLoss = Math.round(book.foLoss);
}

/** One F&O order at the live price. Futures: the open position is settled to the trade price first. */
async function foTrade(book: Book, ctx: Ctx, key: string, side: Side, lots: number) {
  const { now } = ctx;
  if (now.status !== "open" || now.minute >= DAY_MINUTES) throw new Error(closedMessage(now));
  const c = parseKey(key);
  if (!c || (c.u !== INDEX && !ctx.inst.has(c.u))) throw new Error("That contract doesn't exist.");
  const held = book.fo.get(key);
  if (!held && !tradable(c, now.day, ctx.clock.total_days)) throw new Error("That contract isn't trading. Pick one from the list.");
  if (!Number.isInteger(lots) || lots < 1 || lots > 50) throw new Error("Lots must be a whole number from 1 to 50.");
  const d = await loadDay(now.day);
  const S = spotAt(d, c.u, now.minute);
  if (S == null) throw new Error(`${foCode(ctx, c.u)} isn't trading today.`);
  const pr = await foPricer([c.u], now.day - 45, now.completed);
  let lot = held?.lot;
  if (!lot) {
    const lc = pr.close(c.u, lotDay(c.expiry));
    if (lc == null) throw new Error(`${foCode(ctx, c.u)} has no futures and options for that expiry.`);
    lot = lotSize(lc);
  }
  if (c.kind !== "FUT" && !held && !validStrike(c.strike!, prevOf(d, c.u) ?? S)) throw new Error("Pick a strike from today's option chain.");

  const px = foPriceOf(c, S, now.day, now.minute, pr.iv(c.u, now.day));
  const q = lots * lot * (side === "buy" ? 1 : -1);
  const cur = held?.qty ?? 0;
  const ch = foCharges(ctx.charges, c.kind !== "FUT", side, px * Math.abs(q)).total;
  // futures: settle the open position to this price; options: the premium changes hands
  const cash = -ch + (c.kind === "FUT" ? (px - (held?.mark ?? px)) * cur : -px * q);
  const next = cur + q;
  const reducing = cur !== 0 && Math.abs(next) < Math.abs(cur) && Math.sign(next) !== -Math.sign(cur);
  const avg = cur === 0 || Math.sign(next) !== Math.sign(cur) ? px : Math.abs(next) > Math.abs(cur) ? (held!.avg_price * cur + px * q) / next : held!.avg_price;
  book.acc.cash += Math.round(cash);
  book.setFo({ contract: key, qty: next, lot, avg_price: avg, mark: px });
  foRecord(book, key, side, Math.abs(q), lot, px, ch, now.day, now.minute, null);
  const verb = side === "buy" ? "Bought" : "Sold";
  const what = `${lots} lot${lots > 1 ? "s" : ""} of ${label(ctx, c)} at ₹${fmtPrice(px)}`;
  book.ledger.push({ day: now.day, kind: "fo", amount: Math.round(cash), note: `${verb} ${what}` });
  await markFo(book, ctx);
  const left = available(book, ctx);
  if (!reducing && left < 0) throw new Error(`Not enough margin: you'd be ${inr(-left)} short. Close something or try fewer lots.`);
  return `${verb} ${what} (${fmtQty(lots * lot)} units).`;
}

export async function placeFoOrder(userId: string, key: string, side: Side, lots: number) {
  return (await mutate(userId, (book, ctx) => foTrade(book, ctx, key, side, lots))).result;
}

export async function exitFo(userId: string, key: string) {
  return (await mutate(userId, (book, ctx) => {
    const p = book.fo.get(key);
    if (!p) return "That position is already closed.";
    return foTrade(book, ctx, key, p.qty > 0 ? "sell" : "buy", Math.abs(p.qty) / p.lot);
  })).result;
}
