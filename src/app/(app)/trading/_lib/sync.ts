import "server-only";
import { createAdminClient } from "@/lib/supabase/server";
import { audit } from "@/lib/server";
import type { Me } from "@/lib/auth";
import type { Order, Position } from "./alpaca";

export type ClubOrder = {
  id: string; idempotency_key: string; alpaca_order_id: string | null; thesis_id: string | null; symbol: string;
  side: string; type: string; qty: number; limit_price: number | null; status: string;
  filled_qty: number | null; filled_avg_price: number | null; created_at: string;
};

/**
 * Reconciles this member's club orders with Alpaca (status and fills) and finds activity placed outside the club app.
 * New external orders are logged once to audit_logs so moderators can review them (FR-049).
 */
export async function syncOrders(me: Me, orders: Order[], positions: Position[]) {
  const db = createAdminClient();
  const { data } = await db.from("club_orders")
    .select("id, idempotency_key, alpaca_order_id, thesis_id, symbol, side, type, qty, limit_price, status, filled_qty, filled_avg_price, created_at")
    .eq("user_id", me.id).order("created_at", { ascending: false }).limit(200);
  const club = (data ?? []) as ClubOrder[];
  const byKey = new Map(orders.map((o) => [o.client_order_id, o]));

  const now = new Date().toISOString();
  await Promise.all(club.map((c) => {
    const o = byKey.get(c.idempotency_key);
    if (!o) return;
    const filled = Number(o.filled_qty);
    const avg = o.filled_avg_price ? Number(o.filled_avg_price) : null;
    if (o.status === c.status && filled === Number(c.filled_qty ?? 0) && avg === (c.filled_avg_price === null ? null : Number(c.filled_avg_price)) && o.id === c.alpaca_order_id) return;
    Object.assign(c, { status: o.status, filled_qty: filled, filled_avg_price: avg, alpaca_order_id: o.id });
    return db.from("club_orders").update({ status: o.status, filled_qty: filled, filled_avg_price: avg, alpaca_order_id: o.id, updated_at: now }).eq("id", c.id);
  }));

  const keys = new Set(club.map((c) => c.idempotency_key));
  const external = orders.filter((o) => !keys.has(o.client_order_id));
  const odd = positions.filter((p) => p.side !== "long" || p.asset_class !== "us_equity");

  if (external.length) {
    const { data: seen } = await db.from("audit_logs").select("target_id")
      .eq("action", "trading.external_activity").in("target_id", external.map((o) => o.id));
    const known = new Set((seen ?? []).map((r) => r.target_id));
    // shortcut: external activity is kept in audit_logs (no dedicated table); add one if moderators need to resolve items.
    for (const o of external.filter((o) => !known.has(o.id)).slice(0, 20))
      await audit(me.id, "trading.external_activity", { type: "alpaca_order", id: o.id }, undefined,
        { symbol: o.symbol, side: o.side, qty: o.qty, status: o.status, asset_class: o.asset_class, submitted_at: o.submitted_at });
  }

  return { club, external, odd };
}
