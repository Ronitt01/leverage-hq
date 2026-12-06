import "server-only";
import { createAdminClient } from "@/lib/supabase/server";
import { clockMs } from "./clock";
import { all, getConfig } from "./data";
import { available, fundNavs, mutate } from "./engine";
import { fundExit, twoInARow } from "./club";
import { weekOf } from "./games-pure";
import { inr } from "./format";

// Licences (special access on top of a member's role), the weekly winners that unlock a fund manager's licence,
// and managed funds: a fund follows its manager's own portfolio, members buy units, and money comes out weekly.

const db = () => createAdminClient();
export type Licence = "bot_builder" | "fund_manager";

export async function licencesOf(userId: string) {
  const { data } = await db().from("market_licences").select("kind").eq("user_id", userId);
  return new Set((data ?? []).map((l) => l.kind as Licence));
}

export async function grantLicence(userId: string, kind: Licence, by: string) {
  const { error } = await db().from("market_licences").upsert({ user_id: userId, kind, granted_by: by }, { onConflict: "user_id,kind", ignoreDuplicates: true });
  if (error) throw new Error(error.message);
}

export async function revokeLicence(userId: string, kind: Licence) {
  const { error } = await db().from("market_licences").delete().eq("user_id", userId).eq("kind", kind);
  if (error) throw new Error(error.message);
}

const istToday = () => new Date(clockMs() + 330 * 60_000).toISOString().slice(0, 10);
export const thisWeek = () => weekOf(istToday());

/**
 * Records #1 on the weekly board for every finished week not yet recorded, ranked like the board: net worth growth from
 * the last close before Monday to the week's last close. Call it only after the board has caught every account up.
 */
export async function recordWeekWinners() {
  const [log, done, cfg] = await Promise.all([
    all<{ day: number; played_on: string }>((a, b) => db().from("market_day_log").select("day, played_on").order("day").range(a, b)),
    db().from("market_week_winners").select("week_start"),
    getConfig(),
  ]);
  const have = new Set((done.data ?? []).map((w) => w.week_start));
  const current = thisWeek();
  const weeks = new Map<string, number>(); // week -> its last day
  for (const r of log) { const w = weekOf(r.played_on); if (w < current) weeks.set(w, Math.max(weeks.get(w) ?? 0, r.day)); }
  const todo = [...weeks].filter(([w]) => !have.has(w));
  if (!todo.length) return;
  const baseOf = (w: string) => log.filter((r) => r.played_on < w).at(-1)?.day ?? 0;
  const days = [...new Set(todo.flatMap(([w, end]) => [end, baseOf(w)]).filter((d) => d > 0))];
  const [snaps, accounts, people] = await Promise.all([
    all<{ user_id: string; day: number; net_worth: number }>((a, b) => db().from("market_snapshots").select("user_id, day, net_worth").in("day", days).order("user_id").order("day").range(a, b)),
    all<{ user_id: string; reset_day: number | null }>((a, b) => db().from("market_accounts").select("user_id, reset_day").order("user_id").range(a, b)),
    db().from("profiles").select("id").eq("status", "active"),
  ]);
  const active = new Set((people.data ?? []).map((p) => p.id));
  const snap = new Map(snaps.map((s) => [`${s.user_id}:${s.day}`, Number(s.net_worth)]));
  const rows = todo.map(([w, end]) => {
    const base = baseOf(w);
    let best: { user_id: string; gain: number } | null = null;
    for (const a of accounts) {
      const nw = snap.get(`${a.user_id}:${end}`);
      if (nw == null || !active.has(a.user_id)) continue;
      const s = snap.get(`${a.user_id}:${base}`);
      const gain = nw - (s == null || (a.reset_day != null && a.reset_day > base) ? cfg.rules.starting_cash : s);
      if (!best || gain > best.gain) best = { user_id: a.user_id, gain };
    }
    // a week where even the top of the board lost money has no winner
    return { week_start: w, user_id: best && best.gain > 0 ? best.user_id : null, gain: best?.gain ?? 0 };
  });
  await db().from("market_week_winners").upsert(rows, { onConflict: "week_start", ignoreDuplicates: true });
}

export async function weekWinners() {
  const { data } = await db().from("market_week_winners").select("week_start, user_id, gain").not("user_id", "is", null).order("week_start");
  return (data ?? []).map((w) => ({ ...w, gain: Number(w.gain) }));
}

/** Two weekly wins in a row open the application. Weeks without a winner aren't listed, so they break a run. */
export async function canApply(userId: string) {
  return twoInARow(await weekWinners(), userId);
}

export type Fund = { id: number; manager_id: string; name: string; fee_pct: number; base_day: number; base_worth: number; status: string };

export async function funds() {
  const { data, error } = await db().from("market_funds").select("id, manager_id, name, fee_pct, base_day, base_worth, status, market_fund_stakes(user_id, units, cost, in_week)").order("id");
  if (error) throw new Error(error.message);
  return (data ?? []).map((f) => ({ ...f, base_worth: Number(f.base_worth), stakes: f.market_fund_stakes.map((s) => ({ ...s, units: Number(s.units), cost: Number(s.cost) })) }));
}

export async function launchFund(userId: string, name: string, feePct: number) {
  if (!(await licencesOf(userId)).has("fund_manager")) throw new Error("Running a fund needs a fund manager's licence.");
  name = name.trim();
  if (name.length < 3 || name.length > 40) throw new Error("Name the fund in 3 to 40 characters.");
  if (!Number.isInteger(feePct) || feePct < 0 || feePct > 30) throw new Error("The performance fee can be 0% to 30%.");
  const { data: mine } = await db().from("market_fund_stakes").select("fund_id").eq("user_id", userId).limit(1);
  if (mine?.length) throw new Error("Take your money out of other funds before you launch your own.");
  const { ctx } = await mutate(userId);
  const day = ctx.now.completed;
  const { data: snap } = await db().from("market_snapshots").select("net_worth").eq("user_id", userId).eq("day", day).maybeSingle();
  const worth = snap ? Number(snap.net_worth) : ctx.rules.starting_cash;
  if (worth <= 0) throw new Error("Your net worth needs to be above zero to launch a fund.");
  const { error } = await db().from("market_funds").insert({ manager_id: userId, name, fee_pct: feePct, base_day: day, base_worth: worth });
  if (error) throw new Error(error.code === "23505" ? "You already run a fund, or that name is taken." : error.message);
  return `${name} is open. Its units start at ₹100 and follow your portfolio from the next close.`;
}

async function move(userId: string, fundId: number, plan: (args: { version: number; nav: number; avail: number; day: number; fund: Fund }) => {
  cash: number; units: number; cost: number; fee: number; note: string; kind: "in" | "out"; done: string;
}) {
  const { data: fund } = await db().from("market_funds").select("id, manager_id, name, fee_pct, base_day, base_worth, status").eq("id", fundId).maybeSingle();
  if (!fund || fund.status !== "open") throw new Error("That fund is closed.");
  for (let attempt = 0; attempt < 3; attempt++) {
    await mutate(fund.manager_id); // the manager caught up, so the unit price is struck at the last close
    const { book, ctx } = await mutate(userId);
    const nav = (await fundNavs([fund.id]))(fund.id, ctx.now.completed);
    const p = plan({ version: book.acc.version, nav, avail: available(book, ctx), day: ctx.now.completed, fund: { ...fund, base_worth: Number(fund.base_worth) } });
    // flows count from the next close: that's the first snapshot that can include them
    const { data: ok, error } = await db().rpc("market_fund_move", {
      p_user: userId, p_version: book.acc.version, p_fund: fund.id, p_day: ctx.now.completed + 1, p_kind: p.kind,
      p_cash: p.cash, p_units: p.units, p_cost: p.cost, p_week: thisWeek(), p_fee: p.fee, p_note: p.note,
    });
    if (error) throw new Error(error.message);
    if (ok) return p.done;
  }
  throw new Error("Your account was busy. Try again.");
}

export async function invest(userId: string, fundId: number, amount: number) {
  if (!Number.isInteger(amount) || amount < 100_000) throw new Error("Put in at least ₹1,000.");
  const { data: own } = await db().from("market_funds").select("id").eq("manager_id", userId).maybeSingle();
  if (own) throw new Error("Fund managers can't buy into funds.");
  return move(userId, fundId, ({ nav, avail, fund }) => {
    if (fund.manager_id === userId) throw new Error("That's your own fund.");
    if (nav <= 0) throw new Error("That fund has lost everything. It takes no new money.");
    if (amount > avail) throw new Error(`You have ${inr(Math.max(0, avail))} available.`);
    return { kind: "in", cash: -amount, units: amount / nav, cost: amount, fee: 0, note: `Bought units of ${fund.name}`, done: `Put ${inr(amount)} into ${fund.name} at ₹${(nav / 100).toFixed(2)} a unit. You can take it out from next week.` };
  });
}

export async function withdraw(userId: string, fundId: number) {
  const { data: stake } = await db().from("market_fund_stakes").select("units, cost, in_week").eq("fund_id", fundId).eq("user_id", userId).maybeSingle();
  if (!stake) throw new Error("You have nothing in that fund.");
  if (stake.in_week >= thisWeek()) throw new Error("Money put in this week comes out from next Monday (IST).");
  return move(userId, fundId, ({ nav, fund }) => {
    const x = fundExit(Number(stake.units), nav, Number(stake.cost), fund.fee_pct);
    return {
      kind: "out", cash: x.payout, units: -Number(stake.units), cost: -Number(stake.cost), fee: x.fee, note: `Sold units of ${fund.name}`,
      done: `Took ${inr(x.payout)} out of ${fund.name}${x.fee ? ` after a ${inr(x.fee)} performance fee` : ""}.`,
    };
  });
}

export async function applyForLicence(userId: string, pitch: string) {
  if ((await licencesOf(userId)).has("fund_manager")) throw new Error("You already hold a fund manager's licence.");
  if (!(await canApply(userId))) throw new Error("Finish #1 on the weekly board two weeks in a row to apply.");
  pitch = pitch.trim();
  if (pitch.length < 20 || pitch.length > 600) throw new Error("Tell the reviewers how you'd run the fund in 20 to 600 characters.");
  const { data: prev } = await db().from("market_fund_applications").select("status").eq("user_id", userId).maybeSingle();
  if (prev?.status === "pending") throw new Error("Your application is already with the reviewers.");
  const { error } = await db().from("market_fund_applications").upsert({ user_id: userId, pitch, status: "pending", decided_by: null, decided_at: null, created_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
  return "Application sent. An admin or trading moderator will review it.";
}

export async function decide(userId: string, approve: boolean, by: string) {
  const { data, error } = await db().from("market_fund_applications").update({ status: approve ? "approved" : "rejected", decided_by: by, decided_at: new Date().toISOString() })
    .eq("user_id", userId).eq("status", "pending").select("user_id");
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error("That application was already decided.");
  if (approve) await grantLicence(userId, "fund_manager", by);
}
