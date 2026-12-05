import "server-only";
import { createAdminClient } from "@/lib/supabase/server";
import { DAY_MINUTES, marketNow, type MarketNow } from "./clock";
import { getClock, getInstruments, loadDay } from "./data";
import { priceAt } from "./prices";
import { available, closedMessage, getIpos, mutate, type Application, type Ipo } from "./engine";
import { inr } from "./format";

// The IPO board. The market_ipos row holds the whole GMP series (it's derived from the listing price),
// so only the value for the current day ever leaves the server.

export type IpoPhase = "upcoming" | "open" | "allotment" | "listed";
export type IpoView = {
  id: number; code: string; name: string; sector: string; phase: IpoPhase;
  open_day: number; close_day: number; listing_day: number;
  issue_price: number; lot: number; max_lots: number;
  gmp: number | null; gmpAuto: number | null; gmpManual: boolean; subscription: number | null; listingOpen: number | null;
  mine: Pick<Application, "lots" | "amount" | "status" | "allotted_lots"> | null;
};

const LISTED_SHOWN_FOR = 20; // days a listed IPO stays on the board

export function phaseOf(ipo: Ipo, now: MarketNow): IpoPhase | null {
  const cur = now.day;
  if (cur < 1 || cur < ipo.announce_day || cur > ipo.listing_day + LISTED_SHOWN_FOR) return null;
  if (cur >= ipo.listing_day) return "listed";
  if (now.completed >= ipo.close_day) return "allotment";
  return cur >= ipo.open_day ? "open" : "upcoming";
}

const autoGmp = (ipo: Ipo, day: number) => ipo.gmp[Math.min(ipo.gmp.length - 1, Math.max(0, day - ipo.announce_day))];

/** Retail subscription so far: bids pile up late, like real IPOs. */
function subscription(ipo: Ipo, now: MarketNow, phase: IpoPhase) {
  if (phase === "upcoming") return null;
  if (phase !== "open") return ipo.retail_sub;
  const today = now.status === "open" ? now.minute / DAY_MINUTES : 1;
  const frac = Math.min(1, (now.day - ipo.open_day + today) / (ipo.close_day - ipo.open_day + 1));
  return Math.round(ipo.retail_sub * frac ** 1.6 * 100) / 100;
}

/** Everything on the board right now; with a user, their applications too (after settling their account). */
export async function ipoBoard(userId?: string): Promise<{ now: MarketNow; ipos: IpoView[]; available: number }> {
  const db = createAdminClient();
  let now: MarketNow, ipos: Map<number, Ipo>, avail = 0;
  if (userId) {
    const { book, ctx } = await mutate(userId);
    ({ now, ipos } = ctx);
    avail = available(book, ctx);
  } else [now, ipos] = await Promise.all([getClock().then((c) => marketNow(c)), getIpos()]);
  const inst = new Map((await getInstruments()).map((i) => [i.id, i]));
  const shown = [...ipos.values()].map((i) => ({ ipo: i, phase: phaseOf(i, now) })).filter((x): x is { ipo: Ipo; phase: IpoPhase } => x.phase != null);
  if (!shown.length) return { now, ipos: [], available: avail };

  const ids = shown.map((x) => x.ipo.instrument_id);
  const [mine, opens] = await Promise.all([
    userId ? db.from("market_ipo_applications").select("instrument_id, lots, amount, status, allotted_lots").eq("user_id", userId).in("instrument_id", ids) : Promise.resolve({ data: [] }),
    listingOpens(shown.filter((x) => x.phase === "listed").map((x) => x.ipo), now),
  ]);
  const apps = new Map((mine.data ?? []).filter((a) => a.status !== "cancelled").map((a) => [a.instrument_id, { ...a, amount: Number(a.amount) }]));
  const order: IpoPhase[] = ["open", "upcoming", "allotment", "listed"];
  return {
    now, available: avail,
    ipos: shown.map(({ ipo, phase }) => {
      const i = inst.get(ipo.instrument_id)!;
      const auto = phase === "listed" ? null : autoGmp(ipo, now.day);
      return {
        id: i.id, code: i.code, name: i.name, sector: i.sector, phase,
        open_day: ipo.open_day, close_day: ipo.close_day, listing_day: ipo.listing_day,
        issue_price: ipo.issue_price, lot: ipo.lot, max_lots: ipo.max_lots,
        gmp: phase === "listed" ? null : ipo.gmp_override ?? auto, gmpAuto: userId ? null : auto, gmpManual: phase !== "listed" && ipo.gmp_override != null,
        subscription: subscription(ipo, now, phase), listingOpen: opens.get(i.id) ?? null,
        mine: (apps.get(i.id) as IpoView["mine"]) ?? null,
      };
    }).sort((a, b) => order.indexOf(a.phase) - order.indexOf(b.phase) || (a.phase === "listed" ? b.listing_day - a.listing_day : a.listing_day - b.listing_day)),
  };
}

async function listingOpens(list: Ipo[], now: MarketNow) {
  const out = new Map<number, number>();
  const past = list.filter((i) => i.listing_day <= now.completed);
  if (past.length) {
    const { data } = await createAdminClient().from("market_daily").select("instrument_id, day, o").in("instrument_id", past.map((i) => i.instrument_id));
    for (const r of data ?? []) if (past.some((i) => i.instrument_id === r.instrument_id && i.listing_day === r.day)) out.set(r.instrument_id, r.o);
  }
  const today = list.filter((i) => i.listing_day === now.day && now.day > now.completed);
  if (today.length) {
    const d = await loadDay(now.day);
    for (const i of today) { const px = priceAt(d, i.instrument_id - 1, 0); if (px != null) out.set(i.instrument_id, px); }
  }
  return out;
}

export async function applyIpo(userId: string, instrumentId: number, lots: number) {
  const { result } = await mutate(userId, (book, ctx) => {
    const { now } = ctx;
    const ipo = ctx.ipos.get(instrumentId);
    const code = ctx.inst.get(instrumentId)?.code;
    const phase = ipo && phaseOf(ipo, now);
    if (!ipo || !phase) throw new Error("That IPO isn't on the board.");
    if (phase === "upcoming") throw new Error(`Applications open on Day ${ipo.open_day}.`);
    if (phase !== "open" || ipo.allotted) throw new Error("Applications for this IPO have closed.");
    if (now.status !== "open") throw new Error(closedMessage(now));
    if (!Number.isInteger(lots) || lots < 1 || lots > ipo.max_lots) throw new Error(`Apply for 1 to ${ipo.max_lots} lots.`);
    const prev = book.apps.get(instrumentId);
    if (prev && prev.status !== "applied") throw new Error("You already have shares from this IPO.");
    const back = prev?.amount ?? 0;
    const amount = lots * ipo.lot * ipo.issue_price;
    const avail = available(book, ctx) + back;
    if (amount > avail) throw new Error(`Not enough money. ${lots} lot${lots > 1 ? "s" : ""} need ${inr(amount)} and you have ${inr(Math.max(0, avail))} available.`);
    book.acc.cash += back - amount;
    book.setApp({ instrument_id: instrumentId, lots, amount, applied_day: now.day, status: "applied", allotted_lots: null });
    book.ledger.push({ day: now.day, kind: "ipo", amount: back - amount, note: `${prev ? "Changed IPO application to" : "Applied for"} ${lots} lot${lots > 1 ? "s" : ""} of ${code}` });
    return `${prev ? "Application changed" : "Applied"}: ${lots} lot${lots > 1 ? "s" : ""} of ${code}, ${inr(amount)} blocked until allotment after Day ${ipo.close_day}.`;
  });
  return result;
}

export async function cancelIpo(userId: string, instrumentId: number) {
  const { result } = await mutate(userId, (book, ctx) => {
    const ipo = ctx.ipos.get(instrumentId);
    const prev = book.apps.get(instrumentId);
    if (!ipo || !prev || prev.status !== "applied") return "There's no application to cancel.";
    if (ipo.allotted || ctx.now.completed >= ipo.close_day) throw new Error("Applications have closed, so it can't be cancelled now.");
    book.acc.cash += prev.amount;
    book.setApp({ ...prev, status: "cancelled" });
    book.ledger.push({ day: ctx.now.day, kind: "ipo", amount: prev.amount, note: `Cancelled IPO application for ${ctx.inst.get(instrumentId)?.code}` });
    return "Application cancelled. The money is back in your account.";
  });
  return result;
}
