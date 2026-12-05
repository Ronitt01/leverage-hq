"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/server";
import { audit, run, str, type ActionState } from "@/lib/server";
import { anchorForNextSlot, marketNow } from "@/lib/market/clock";
import { getClock } from "@/lib/market/data";
import { resetAccount, syncDayLog } from "@/lib/market/engine";

const setClock = async (patch: object) => {
  const { error } = await createAdminClient().from("market_clock").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", true);
  if (error) throw error;
};
const when = (ms: number) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", hour: "2-digit", minute: "2-digit" }).format(ms);

export async function startMarket(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireRole();
    const clock = await getClock();
    if (clock.total_days < 1) throw new Error("No market data is loaded yet.");
    const now = marketNow(clock);
    if (now.status === "open" || now.status === "closed") throw new Error("The market is already running. Pause it first.");
    const day = Number(str(fd, "day") || 1);
    if (!Number.isInteger(day) || day < 1 || day > clock.total_days) throw new Error(`Pick a day from 1 to ${clock.total_days}.`);
    await syncDayLog(clock, now);
    const a = anchorForNextSlot(day);
    await setClock({ anchor_date: a.anchor_date, anchor_day: a.anchor_day, start_day: day, paused_day: null, paused_minute: null });
    // accounts opened before the start couldn't trade; skip them past the days that are history, not played
    const { error } = await createAdminClient().from("market_accounts").update({ opened_day: day - 1, settled_day: day - 1 }).lt("settled_day", day - 1);
    if (error) throw error;
    await createAdminClient().from("market_ledger").update({ day: day - 1 }).eq("kind", "start").lt("day", day - 1);
    await audit(me.id, "market.start", { type: "market", id: "clock" }, undefined, { day });
    revalidatePath("/", "layout");
    return `Day ${day} opens at ${when(a.starts)} IST.`;
  });
}

export async function pauseMarket(): Promise<ActionState> {
  return run(async () => {
    const me = await requireRole();
    const clock = await getClock();
    const now = marketNow(clock);
    if (now.status !== "open" && now.status !== "closed") throw new Error("The market isn't running.");
    await syncDayLog(clock, now); // record the days played under the old timing first
    const paused = now.status === "open" ? { paused_day: now.day, paused_minute: Math.round(now.minute * 1000) / 1000 } : { paused_day: now.completed, paused_minute: null };
    await setClock(paused);
    const after = { ...clock, ...paused };
    await syncDayLog(after, marketNow(after));
    await audit(me.id, "market.pause", { type: "market", id: "clock" }, undefined, paused);
    revalidatePath("/", "layout");
    return now.status === "open" ? `Paused during Day ${now.day}. That day now counts as finished.` : "Paused.";
  });
}

export async function resumeMarket(): Promise<ActionState> {
  return run(async () => {
    const me = await requireRole();
    const clock = await getClock();
    if (clock.paused_day == null) throw new Error("The market isn't paused.");
    const day = clock.paused_day + 1;
    if (day > clock.total_days) throw new Error("There are no days left to play.");
    const a = anchorForNextSlot(day);
    await setClock({ anchor_date: a.anchor_date, anchor_day: a.anchor_day, start_day: day, paused_day: null, paused_minute: null });
    await audit(me.id, "market.resume", { type: "market", id: "clock" }, undefined, { day });
    revalidatePath("/", "layout");
    return `Day ${day} opens at ${when(a.starts)} IST.`;
  });
}

export async function setGmp(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireRole();
    const id = Number(str(fd, "instrument_id"));
    const raw = str(fd, "gmp").replace(/[,₹s]/g, "");
    const clear = fd.get("clear") != null || raw === "";
    const value = clear ? null : Math.round(Number(raw) * 100);
    if (value != null && (!Number.isFinite(value) || Math.abs(value) > 1e9)) throw new Error("Enter the GMP in rupees per share, for example 45 or -12.");
    const { error } = await createAdminClient().from("market_ipos")
      .update({ gmp_override: value, gmp_override_at: clear ? null : new Date().toISOString() }).eq("instrument_id", id);
    if (error) throw error;
    await audit(me.id, "market.gmp", { type: "ipo", id: String(id) }, undefined, { gmp: value });
    revalidatePath("/market/ipo");
    revalidatePath("/admin/market");
    return clear ? "GMP is back to the computed value." : "GMP updated. Members see it now.";
  });
}

const RULES: [string, number, number][] = [["starting_cash", 1000, 1e9], ["loan_limit", 0, 1e9], ["loan_rate_pct", 0, 10], ["mis_leverage", 1, 20]];
const EQUITY = ["brokerage_pct", "brokerage_min", "brokerage_max", "stt_delivery_pct", "stt_intraday_sell_pct", "exchange_pct", "sebi_pct", "ipft_pct", "stamp_delivery_pct", "stamp_intraday_pct", "dp_charge", "square_off_fee"];
const FO = ["brokerage_per_order", "stt_futures_sell_pct", "stt_options_sell_pct", "exchange_futures_pct", "exchange_options_pct", "stamp_futures_pct", "stamp_options_pct", "ipft_futures_pct", "ipft_options_pct"];

export async function saveMarketSettings(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireRole();
    const num = (k: string, min = 0, max = 1e6) => {
      const v = Number(str(fd, k));
      if (!Number.isFinite(v) || v < min || v > max) throw new Error(`Check "${k.replaceAll("_", " ")}": it must be a number from ${min} to ${max}.`);
      return v;
    };
    const rules = Object.fromEntries(RULES.map(([k, min, max]) => [k, num(k, min, max)]));
    const charges = {
      gst_pct: num("gst_pct", 0, 100),
      equity: Object.fromEntries(EQUITY.map((k) => [k, num(`equity.${k}`)])),
      fo: Object.fromEntries(FO.map((k) => [k, num(`fo.${k}`)])),
    };
    if (charges.equity.brokerage_min > charges.equity.brokerage_max) throw new Error("Minimum brokerage can't be above the maximum.");
    const at = new Date().toISOString();
    const { error } = await createAdminClient().from("app_settings").upsert([
      { key: "market_rules", value: rules, updated_at: at },
      { key: "market_charges", value: charges, updated_at: at },
    ]);
    if (error) throw error;
    await audit(me.id, "market.settings", { type: "settings", id: "market" }, undefined, { rules, charges });
    revalidatePath("/", "layout");
    return "Saved. New orders use these numbers from now on.";
  });
}

export async function resetPortfolio(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireRole();
    const userId = str(fd, "user_id");
    const reason = str(fd, "reason");
    if (!userId) throw new Error("Pick a member.");
    if (!reason) throw new Error("Give a reason. It goes in the audit log.");
    const db = createAdminClient();
    const { data: acc } = await db.from("market_accounts").select("user_id").eq("user_id", userId).maybeSingle();
    if (!acc) throw new Error("That member hasn't opened the market yet.");
    await resetAccount(userId);
    await audit(me.id, "market.reset", { type: "profile", id: userId }, reason);
    revalidatePath("/admin/market");
    return "Portfolio reset to the starting cash. The leaderboard marks the reset.";
  });
}
