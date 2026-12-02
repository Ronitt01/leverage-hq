"use server";
import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireMe, isAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/server";
import { audit, run, str, need, type ActionState } from "@/lib/server";
import { alpaca, AlpacaError, AUTHORIZE_URL, canUseTrading, getCreds, missingEnv, redirectUri, tradingSettings } from "./_lib/alpaca";
import { buyCost, checkAsset, checkBuyCash, checkQty, checkSell, checkThesis, SYMBOL_RE } from "./_lib/rules";

async function gate() {
  const me = await requireMe();
  if (!(await canUseTrading(me))) throw new Error("The Trading Lab opens once Alpaca approves the club’s connection.");
  return me;
}

/** Starts Alpaca OAuth for a paper account only (env=paper). */
export async function startConnect() {
  const me = await gate();
  if (missingEnv().oauth.length) throw new Error("Alpaca Connect is not configured yet.");
  const state = randomBytes(24).toString("base64url");
  (await cookies()).set("alpaca_oauth_state", `${state}.${me.id}`, {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: 600, path: "/api/alpaca",
  });
  const url = new URL(AUTHORIZE_URL);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: process.env.ALPACA_CLIENT_ID!,
    redirect_uri: redirectUri(),
    state,
    scope: "account:write trading data",
    env: "paper",
  }).toString();
  redirect(url.toString());
}

export async function connectDemo(): Promise<ActionState> {
  return run(async () => {
    const me = await requireMe();
    if (!isAdmin(me)) throw new Error("Demo mode is for admins only.");
    if (missingEnv().demo.length) throw new Error("Set ALPACA_DEMO_KEY_ID and ALPACA_DEMO_SECRET_KEY first.");
    await createAdminClient().from("alpaca_connections").upsert({
      user_id: me.id, mode: "demo", token_enc: null, status: "connected", connected_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    });
    await audit(me.id, "trading.connect_demo", { type: "user", id: me.id });
    revalidatePath("/trading");
    return "Demo paper account connected.";
  });
}

export async function disconnect(): Promise<ActionState> {
  return run(async () => {
    const me = await requireMe();
    await createAdminClient().from("alpaca_connections")
      .update({ token_enc: null, status: "disconnected", updated_at: new Date().toISOString() }).eq("user_id", me.id);
    await audit(me.id, "trading.disconnect", { type: "user", id: me.id });
    revalidatePath("/trading");
    return "Disconnected. The club app no longer reads or trades your paper account.";
  });
}

export async function placeOrder(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await gate();
    const creds = await getCreds(me);
    if (!creds) throw new Error("Connect your Alpaca paper account first.");
    const api = alpaca(me, creds);
    const db = createAdminClient();

    const symbol = need(fd, "symbol", "Symbol").toUpperCase();
    const side = str(fd, "side") as "buy" | "sell";
    const type = str(fd, "type") as "market" | "limit";
    const qty = Number(str(fd, "qty"));
    const limit = type === "limit" ? Number(str(fd, "limit_price")) : null;
    const key = need(fd, "idempotency_key", "Order key");
    if (!SYMBOL_RE.test(symbol)) throw new Error("Enter a valid US stock symbol.");
    if (side !== "buy" && side !== "sell") throw new Error("Choose buy or sell.");
    if (type !== "market" && type !== "limit") throw new Error("Choose market or limit.");
    if (!/^[A-Za-z0-9-]{16,48}$/.test(key)) throw new Error("Invalid order key. Reload the page.");
    const q = checkQty(qty);
    if (!q.ok) throw new Error(q.reason);
    if (type === "limit" && !(limit! > 0 && limit! < 1_000_000)) throw new Error("Enter a limit price above 0.");

    // Idempotency: a retry with the same key never creates a second order.
    const { data: existing } = await db.from("club_orders").select("id, alpaca_order_id, thesis_id, status").eq("idempotency_key", key).maybeSingle();
    if (existing?.alpaca_order_id) return "This order was already submitted.";
    if (existing?.status === "failed") throw new Error("This order was rejected. Reload the page to start a new one.");
    if (existing) {
      const found = await api.orderByClientId(key);
      if (found) {
        await db.from("club_orders").update({ alpaca_order_id: found.id, status: found.status, updated_at: new Date().toISOString() }).eq("id", existing.id);
        if (existing.thesis_id) await db.from("trade_theses").update({ locked_at: new Date().toISOString() }).eq("id", existing.thesis_id);
        revalidatePath("/trading");
        return "Order confirmed with Alpaca.";
      }
    }

    // Rule checks against live paper-account state.
    const { blocklist } = await tradingSettings();
    const asset = await api.asset(symbol).catch((e) => { throw e instanceof AlpacaError && e.status === 404 ? new Error(`${symbol} was not found.`) : e; });
    const a = checkAsset(asset, blocklist);
    if (!a.ok) throw new Error(a.reason);

    let thesisId = existing?.thesis_id ?? null;
    if (side === "buy") {
      const [account, last] = await Promise.all([api.account(), type === "market" ? api.lastPrice(symbol) : null]);
      const c = checkBuyCash(buyCost(qty, type, limit, last?.price ?? null), Number(account.cash));
      if (!c.ok) throw new Error(c.reason);
      if (!thesisId) {
        const t = { thesis: str(fd, "thesis"), catalyst: str(fd, "catalyst"), horizon: str(fd, "horizon"), risk: str(fd, "risk"), invalidation: str(fd, "invalidation") };
        const tc = checkThesis(t);
        if (!tc.ok) throw new Error(tc.reason);
        const { data, error } = await db.from("trade_theses").insert({ user_id: me.id, symbol, ...t }).select("id").single();
        if (error) throw new Error("Could not save your thesis. Nothing was submitted.");
        thesisId = data.id;
      }
    } else {
      const pos = await api.position(symbol);
      const s = checkSell(qty, pos && pos.side === "long" ? Number(pos.qty) : 0);
      if (!s.ok) throw new Error(s.reason);
      const { data } = await db.from("trade_theses").select("id").eq("user_id", me.id).eq("symbol", symbol).order("created_at", { ascending: false }).limit(1).maybeSingle();
      thesisId = data?.id ?? null;
    }

    if (!existing) {
      const { error } = await db.from("club_orders").insert({ user_id: me.id, thesis_id: thesisId, idempotency_key: key, symbol, side, type, qty, limit_price: limit });
      if (error) throw new Error(error.code === "23505" ? "This order is already being submitted." : "Could not record the order. Nothing was submitted.");
    }

    let order;
    try {
      order = await api.submit({ symbol, qty, side, type, limit_price: limit ?? undefined, client_order_id: key });
    } catch (e) {
      // A definite rejection frees nothing but marks the attempt; a timeout stays pending so a retry can reconcile it.
      if (e instanceof AlpacaError && e.status >= 400 && e.status < 500)
        await db.from("club_orders").update({ status: "failed", updated_at: new Date().toISOString() }).eq("idempotency_key", key);
      throw e;
    }
    await db.from("club_orders").update({ alpaca_order_id: order.id, status: order.status, updated_at: new Date().toISOString() }).eq("idempotency_key", key);
    if (thesisId && side === "buy") await db.from("trade_theses").update({ locked_at: new Date().toISOString() }).eq("id", thesisId).is("locked_at", null);
    await audit(me.id, "trading.order", { type: "club_order", id: key }, undefined, { symbol, side, type, qty });
    revalidatePath("/trading");
    return `${side === "buy" ? "Buy" : "Sell"} order for ${qty} ${symbol} sent to Alpaca (${order.status.replace(/_/g, " ")}).`;
  });
}

export async function cancelOrder(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await gate();
    const creds = await getCreds(me);
    if (!creds) throw new Error("Connect your Alpaca paper account first.");
    const id = need(fd, "order_id", "Order");
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Invalid order.");
    await alpaca(me, creds).cancel(id); // the token only reaches this member's own account
    await audit(me.id, "trading.cancel", { type: "alpaca_order", id });
    revalidatePath("/trading");
    return "Cancel requested.";
  });
}

export async function saveReflection(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const me = await requireMe();
    const db = createAdminClient();
    const thesisId = need(fd, "thesis_id", "Thesis");
    const { data: thesis } = await db.from("trade_theses").select("id, symbol").eq("id", thesisId).eq("user_id", me.id).maybeSingle();
    if (!thesis) throw new Error("Thesis not found.");
    const accuracy = str(fd, "thesis_accuracy");
    if (!["right", "partly", "wrong"].includes(accuracy)) throw new Error("Choose how accurate your thesis was.");
    const followed = str(fd, "followed_plan");
    if (followed !== "yes" && followed !== "no") throw new Error("Say whether you followed your plan.");
    const { error } = await db.from("reflections").insert({
      user_id: me.id, thesis_id: thesis.id, symbol: thesis.symbol,
      outcome: need(fd, "outcome", "Outcome"), thesis_accuracy: accuracy, lesson: need(fd, "lesson", "Lesson"), followed_plan: followed === "yes",
    });
    if (error) throw new Error("Could not save the reflection.");
    revalidatePath("/trading");
    return "Reflection saved to your journal.";
  });
}
