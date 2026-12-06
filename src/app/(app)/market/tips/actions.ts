"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/server";
import { audit, notify, run, str, type ActionState } from "@/lib/server";
import { getInstruments, getNow, loadDay } from "@/lib/market/data";
import { DAY_MINUTES } from "@/lib/market/clock";
import { priceAt } from "@/lib/market/prices";
import { SPANS, TIPSTERS, direction, resolvesOn, tipLine } from "@/lib/market/whisper";

/** Admins and trading moderators drop a tip whenever they choose. "true"/"fake" read the replay's future to point it. */
export async function postTip(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireRole(["trading_moderator"]);
    const tipster = TIPSTERS.find((t) => t.key === str(fd, "tipster"));
    const mode = str(fd, "mode"), span = Number(str(fd, "span"));
    if (!tipster) throw new Error("Pick a tipster.");
    if (!["true", "fake", "up", "down"].includes(mode)) throw new Error("Pick whether the tip is true, fake, or which way it points.");
    if (!(SPANS as readonly number[]).includes(span)) throw new Error("Pick how many trading days it plays out over.");

    const { now } = await getNow();
    if (now.day < 1 || now.status === "unstarted" || now.status === "ended") throw new Error("Tips can only go out while the replay is running.");
    const inst = (await getInstruments()).find((i) => i.id === Number(str(fd, "instrument_id")));
    if (!inst || inst.first_day > now.day) throw new Error("Pick a stock that is trading.");

    // the price members see right now: live while trading, the close after it
    const trading = now.status === "open" || now.status === "paused";
    const minute = trading ? now.minute : DAY_MINUTES;
    const base = priceAt(await loadDay(now.day), inst.id - 1, minute);
    if (!base) throw new Error(`${inst.code} has no price right now. Pick another stock.`);
    const resolves = resolvesOn(now.day, trading, span);

    let up: boolean;
    if (mode === "up" || mode === "down") up = mode === "up";
    else {
      const { data } = await createAdminClient().from("market_daily").select("c").eq("instrument_id", inst.id).eq("day", resolves).maybeSingle();
      if (!data) throw new Error(`${inst.code} has no prices that far ahead. Pick fewer days or another stock.`);
      const d = direction(mode as "true" | "fake", base, Number(data.c));
      if (d == null) throw new Error(`${inst.code} ends exactly where it started. Pick another stock.`);
      up = d;
    }
    const own = str(fd, "body").trim();
    if (own && (mode === "true" || mode === "fake")) throw new Error("When you write your own words, pick Up or Down so the words and the tip agree.");
    if (own.length > 280) throw new Error("Keep it under 280 characters.");
    // the display font draws braces like brackets, so {STOCK} and [STOCK] both work
    const body = own ? own.replace(/[{[]STOCK[}\]]/g, inst.code) : tipLine(tipster.key, up, inst.code, Date.now());

    const db = createAdminClient();
    const { data: row, error } = await db.from("market_tips").insert({
      tipster: tipster.key, instrument_id: inst.id, up, mode: own || mode === "up" || mode === "down" ? "manual" : mode,
      body, day: now.day, minute, base_price: base, resolves, created_by: me.id,
    }).select("id").single();
    if (error) throw new Error(error.message);
    await audit(me.id, "market.tip", { type: "market_tip", id: String(row.id) }, undefined, { code: inst.code, mode, span });

    if (fd.get("announce") === "on") {
      const { data: people } = await db.from("profiles").select("id").eq("status", "active");
      await notify((people ?? []).map((p) => p.id).filter((id) => id !== me.id), {
        title: `${tipster.name} has a tip`, body: `Something about ${inst.code}. Trust it at your own risk.`, link: "/market/tips",
      });
    }
    revalidatePath("/market/tips");
    return `Tip out: ${tipster.name} on ${inst.code}, says ${up ? "up" : "down"}. Stamped after Day ${resolves}.`;
  });
}

export async function deleteTip(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireRole(["trading_moderator"]);
    const id = Number(str(fd, "id"));
    const { error } = await createAdminClient().from("market_tips").delete().eq("id", id);
    if (error) throw new Error(error.message);
    await audit(me.id, "market.tip.delete", { type: "market_tip", id: String(id) });
    revalidatePath("/market/tips");
    return "Tip withdrawn.";
  });
}
