"use server";
import { revalidatePath } from "next/cache";
import { requireMe } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/server";
import { run, str, type ActionState } from "@/lib/server";
import { borrow, cancelOrder, exitFo, placeFoOrder, placeOrder, repay, type OrderType } from "@/lib/market/engine";
import { getInstruments } from "@/lib/market/data";
import { applyIpo, cancelIpo } from "@/lib/market/ipo";
import { price as fmtPrice, qty as fmtQty } from "@/lib/market/format";
import { GAMES_OPEN } from "@/lib/market/games-pure";

const rupeesToPaise = (s: string) => Math.round(Number(s.replace(/[,₹\s]/g, "")) * 100);

export async function placeOrderAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireMe();
    const side = str(fd, "side"), product = str(fd, "product"), type = str(fd, "type");
    if (!["buy", "sell"].includes(side) || !["CNC", "MIS", "HOLD"].includes(product) || !["market", "limit", "stop", "target"].includes(type)) throw new Error("Choose buy or sell, delivery or intraday, and an order type.");
    if (product === "HOLD" && !GAMES_OPEN) throw new Error("Takeovers are coming soon. Choose delivery or intraday.");
    const base = {
      instrument_id: Number(str(fd, "instrument_id")),
      side: side as "buy" | "sell",
      product: product as "CNC" | "MIS" | "HOLD",
      qty: Number(str(fd, "qty")),
    };
    const msgs = [await placeOrder(me.id, { ...base, type: type as OrderType, limit_price: type === "market" ? null : rupeesToPaise(str(fd, "limit_price")) })];
    // a market buy can carry a stop-loss and a target: placed right after the shares are bought
    if (side === "buy" && type === "market") {
      for (const [k, t] of [["stop_price", "stop"], ["target_price", "target"]] as const) {
        if (!str(fd, k)) continue;
        try { msgs.push(await placeOrder(me.id, { ...base, side: "sell", type: t, limit_price: rupeesToPaise(str(fd, k)) })); }
        catch (e) { msgs.push(`${t === "stop" ? "Stop-loss" : "Target"} not set: ${(e as Error).message}`); }
      }
    }
    revalidatePath("/market", "layout");
    return msgs.join(" ");
  });
}

export async function cancelOrderAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireMe();
    const msg = await cancelOrder(me.id, Number(str(fd, "order_id")));
    revalidatePath("/market", "layout");
    return msg;
  });
}

export async function borrowAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireMe();
    const msg = await borrow(me.id, rupeesToPaise(str(fd, "amount")));
    revalidatePath("/market", "layout");
    return msg;
  });
}

export async function repayAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireMe();
    const msg = await repay(me.id, rupeesToPaise(str(fd, "amount")));
    revalidatePath("/market", "layout");
    return msg;
  });
}

/** Posts one of your filled trades to #trades. Nothing else about your account is shown. */
export async function shareTradeAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireMe();
    const db = createAdminClient();
    const { data: o } = await db.from("market_orders").select("id, instrument_id, side, product, qty, fill_price, day, status, shared_message_id, reason")
      .eq("id", Number(str(fd, "order_id"))).eq("user_id", me.id).maybeSingle();
    if (!o || o.status !== "filled") throw new Error("Only filled trades can be shared.");
    if (o.shared_message_id) return "Already shared in #trades.";
    const { data: ch } = await db.from("channels").select("id").eq("name", "trades").eq("archived", false).maybeSingle();
    if (!ch) throw new Error("The #trades channel isn't available.");
    const inst = (await getInstruments()).find((i) => i.id === o.instrument_id);
    const note = str(fd, "note").slice(0, 500);
    const body = `${o.side === "buy" ? "Bought" : "Sold"} ${fmtQty(o.qty)} ${inst?.code} (${inst?.name}) at ₹${fmtPrice(o.fill_price!)}, ${o.product === "MIS" ? "intraday" : o.product === "HOLD" ? "as a takeover stake" : "delivery"}, on Day ${o.day}.${note ? `\n\n${note}` : ""}`;
    const { data: msg, error } = await db.from("messages").insert({ channel_id: ch.id, author_id: me.id, body }).select("id").single();
    if (error) throw error;
    await db.from("market_orders").update({ shared_message_id: msg.id }).eq("id", o.id);
    revalidatePath("/market/portfolio");
    return "Shared in #trades.";
  });
}

export async function applyIpoAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireMe();
    const msg = await applyIpo(me.id, Number(str(fd, "instrument_id")), Number(str(fd, "lots")));
    revalidatePath("/market", "layout");
    return msg;
  });
}

export async function cancelIpoAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireMe();
    const msg = await cancelIpo(me.id, Number(str(fd, "instrument_id")));
    revalidatePath("/market", "layout");
    return msg;
  });
}

export async function placeFoAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireMe();
    const side = str(fd, "side");
    if (side !== "buy" && side !== "sell") throw new Error("Choose buy or sell.");
    const msg = await placeFoOrder(me.id, str(fd, "contract"), side, Number(str(fd, "lots")));
    revalidatePath("/market", "layout");
    return msg;
  });
}

export async function exitFoAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireMe();
    const msg = await exitFo(me.id, str(fd, "contract"));
    revalidatePath("/market", "layout");
    return msg;
  });
}
