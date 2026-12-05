"use server";
import { revalidatePath } from "next/cache";
import { isAdmin, requireMe } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/server";
import { audit, run, str, type ActionState } from "@/lib/server";
import { getInstruments, getNow } from "@/lib/market/data";
import { currentDeal } from "@/lib/market/deals";
import { DEBTS, GAMES_OPEN, dealEquity } from "@/lib/market/games-pure";

const CLOSED = "Coming soon: this isn’t open yet.";
import { fundAvailable, mutate } from "@/lib/market/engine";
import { inr } from "@/lib/market/format";
import { latestSeason } from "@/lib/market/tycoon";

export async function placeBid(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    if (!GAMES_OPEN) throw new Error(CLOSED);
    const me = await requireMe();
    const price = Math.round(Number(str(fd, "price")) * 10) / 10, debt = Number(str(fd, "debt"));
    if (!Number.isFinite(price) || price < 50 || price > 200) throw new Error("Bid between 50 and 200.");
    if (!(DEBTS as readonly number[]).includes(debt)) throw new Error("Choose how much to borrow.");
    // always this week's deal, worked out on the server, so a bid can't land on a closed week
    const { week, deal } = await currentDeal();
    if (!deal) throw new Error("There’s no deal this week yet.");
    const { book, ctx } = await mutate(me.id);
    const free = fundAvailable(book, ctx);
    if (dealEquity(price, debt) > free) throw new Error(`Your part of this bid is ${inr(dealEquity(price, debt))}, and your takeover fund has ${inr(Math.max(0, free))} free. Borrow more or bid lower.`);
    const { error } = await createAdminClient().from("market_deal_bids")
      .upsert({ week, user_id: me.id, price, debt, updated_at: new Date().toISOString() }, { onConflict: "week,user_id" });
    if (error) throw new Error(error.message);
    revalidatePath("/market/deals");
    return `Bid saved: ${price} with ${debt}% borrowed. You can change it until the week ends.`;
  });
}

export async function pickSector(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    if (!GAMES_OPEN) throw new Error(CLOSED);
    const me = await requireMe();
    const groupId = str(fd, "group_id"), sector = str(fd, "sector");
    const db = createAdminClient();
    const [season, { now }, member, insts] = await Promise.all([
      latestSeason(), getNow(),
      db.from("group_members").select("user_id").eq("group_id", groupId).eq("user_id", me.id).maybeSingle(),
      getInstruments(),
    ]);
    if (!season) throw new Error("No season to pick for.");
    if (now.completed >= season.start_day) throw new Error("This season has started. Picks are closed.");
    if (!member.data) throw new Error("You can only pick for your own group.");
    if (!insts.some((i) => i.sector === sector)) throw new Error("Choose a sector.");
    const { error } = await db.from("tycoon_picks").insert({ season_id: season.id, group_id: groupId, sector, picked_by: me.id });
    if (error?.code === "23505") throw new Error("Too late: that sector or your group’s pick is already taken.");
    if (error) throw new Error(error.message);
    revalidatePath("/market/tycoon");
    return `Your group plays ${sector} this season.`;
  });
}

export async function createSeason(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    if (!GAMES_OPEN) throw new Error(CLOSED);
    const me = await requireMe();
    if (!isAdmin(me)) throw new Error("Only admins can start a season.");
    const name = str(fd, "name"), start = Number(str(fd, "start_day")), length = Number(str(fd, "length"));
    const { clock, now } = await getNow();
    if (name.length < 2 || name.length > 60) throw new Error("Name it in 2 to 60 characters.");
    if (!Number.isInteger(start) || start <= now.completed) throw new Error(`Start on a day that hasn’t finished yet (after Day ${now.completed}).`);
    if (!Number.isInteger(length) || length < 5 || length > 200) throw new Error("A season lasts 5 to 200 replay days.");
    if (start + length - 1 > clock.total_days) throw new Error("That season runs past the end of the replay.");
    const { data, error } = await createAdminClient().from("tycoon_seasons").insert({ name, start_day: start, end_day: start + length - 1 }).select("id").single();
    if (error) throw new Error(error.message);
    await audit(me.id, "tycoon.season_create", { type: "tycoon_season", id: String(data.id) });
    revalidatePath("/market/tycoon");
    return `${name} starts on Day ${start}. Groups can pick their sectors now.`;
  });
}
