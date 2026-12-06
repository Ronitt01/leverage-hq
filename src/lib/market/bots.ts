import "server-only";
import { createAdminClient } from "@/lib/supabase/server";
import { all, getConfig } from "./data";
import { lookback, parseRules, runBot, type BotRules, type Daily } from "./club";
import { licencesOf } from "./funds";
import type { MarketNow } from "./clock";

// The bot league: members with a bot builder's licence set rules (never code), and each bot trades a paper book on the
// replay's daily prices from the day it goes live. Results are worked out on read, only from days already played.

const db = () => createAdminClient();
export const MAX_BOTS = 3; // live bots per builder

export async function league(now: MarketNow) {
  const { data, error } = await db().from("market_bots").select("id, owner_id, name, rules, start_day, retired_day").order("id");
  if (error) throw new Error(error.message);
  const bots = (data ?? []).map((b) => ({ ...b, rules: parseRules(b.rules as Parameters<typeof parseRules>[0]) }));
  const end = now.completed;
  const capital = (await getConfig()).rules.starting_cash;
  const ids = [...new Set(bots.flatMap((b) => b.rules.universe))];
  const from = Math.min(...bots.map((b) => b.start_day - lookback(b.rules)));
  const bars = ids.length && end >= 1 ? await all<Daily & { instrument_id: number }>((a, b) => db().from("market_daily").select("instrument_id, day, o, h, l, c")
    .in("instrument_id", ids).gte("day", Math.max(1, from)).lte("day", end).order("instrument_id").order("day").range(a, b)) : [];
  const series = new Map<number, Daily[]>();
  for (const b of bars) series.set(b.instrument_id, [...(series.get(b.instrument_id) ?? []), b]);
  return bots.map((b) => {
    const mine = new Map(b.rules.universe.map((id) => [id, series.get(id) ?? []]));
    const last = Math.min(b.retired_day ?? end, end);
    const run = runBot(b.rules, mine, b.start_day, last, capital);
    return { ...b, capital, ...run, ret: run.worth / capital - 1, days: Math.max(0, last - b.start_day + 1) };
  }).sort((a, b) => b.ret - a.ret);
}

export async function createBot(userId: string, name: string, rules: BotRules, now: MarketNow) {
  if (!(await licencesOf(userId)).has("bot_builder")) throw new Error("Building bots needs a bot builder's licence.");
  name = name.trim();
  if (name.length < 3 || name.length > 30) throw new Error("Name the bot in 3 to 30 characters.");
  if (now.completed < 1) throw new Error("Bots go live once the replay has played a day.");
  const { count } = await db().from("market_bots").select("id", { count: "exact", head: true }).eq("owner_id", userId).is("retired_day", null);
  if ((count ?? 0) >= MAX_BOTS) throw new Error(`You can run ${MAX_BOTS} bots at once. Retire one first.`);
  // it reads signals from the last close, so its first trade is at the next open
  const { error } = await db().from("market_bots").insert({ owner_id: userId, name, rules, start_day: now.completed });
  if (error) throw new Error(error.code === "23505" ? "That name is taken." : error.message);
  return `${name} is live. It trades from the next open.`;
}

export async function retireBot(userId: string, id: number, now: MarketNow) {
  const { data, error } = await db().from("market_bots").update({ retired_day: now.completed }).eq("id", id).eq("owner_id", userId).is("retired_day", null).select("name");
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error("That bot is already retired.");
  return `${data[0].name} is retired. Its record stays on the board.`;
}
