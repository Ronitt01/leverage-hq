import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/server";
import { isAdmin, type Me } from "@/lib/auth";

// Paper endpoints only. There is deliberately no live URL anywhere in this app (FR-050).
const PAPER = "https://paper-api.alpaca.markets";
const DATA = "https://data.alpaca.markets";
export const AUTHORIZE_URL = "https://app.alpaca.markets/oauth/authorize";
export const TOKEN_URL = "https://api.alpaca.markets/oauth/token";
export const redirectUri = () => `${process.env.APP_URL}/api/alpaca/callback`;

// ---------------------------------------------------------------- token encryption (AES-256-GCM)
function key() {
  const k = Buffer.from(process.env.APP_ENCRYPTION_KEY ?? "", "base64");
  if (k.length !== 32) throw new Error("APP_ENCRYPTION_KEY must be 32 bytes, base64-encoded.");
  return k;
}
export function encrypt(plain: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), body].map((b) => b.toString("base64")).join(".");
}
function decrypt(enc: string) {
  const [iv, tag, body] = enc.split(".").map((s) => Buffer.from(s, "base64"));
  const d = createDecipheriv("aes-256-gcm", key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(body), d.final()]).toString("utf8");
}

// ---------------------------------------------------------------- setup + settings
export function missingEnv() {
  const oauth = ["ALPACA_CLIENT_ID", "ALPACA_CLIENT_SECRET", "APP_URL", "APP_ENCRYPTION_KEY"].filter((k) => !process.env[k]);
  const demo = ["ALPACA_DEMO_KEY_ID", "ALPACA_DEMO_SECRET_KEY"].filter((k) => !process.env[k]);
  return { oauth, demo };
}

export async function tradingSettings() {
  const { data } = await createAdminClient().from("app_settings").select("key, value").in("key", ["trading_enabled", "stock_blocklist"]);
  const get = (k: string) => data?.find((r) => r.key === k)?.value;
  const blocklist = get("stock_blocklist");
  return { enabled: get("trading_enabled") === true, blocklist: Array.isArray(blocklist) ? (blocklist as string[]) : [] };
}

/** Members may trade only when the switch is on; admins always can (demo before approval). */
export async function canUseTrading(me: Me) {
  return isAdmin(me) || (await tradingSettings()).enabled;
}

// ---------------------------------------------------------------- client
type Creds = { kind: "oauth"; token: string } | { kind: "demo"; keyId: string; secret: string };
export class AlpacaError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** The member's credentials, or null when not connected. Never returned to the browser. */
export async function getCreds(me: Me): Promise<Creds | null> {
  const { data } = await createAdminClient().from("alpaca_connections").select("mode, token_enc, status").eq("user_id", me.id).maybeSingle();
  if (!data || data.status === "disconnected") return null;
  // shortcut: demo mode uses the developer's own paper API key and exists only until Alpaca approves the Connect app; remove it then.
  if (data.mode === "demo") {
    const { ALPACA_DEMO_KEY_ID: keyId, ALPACA_DEMO_SECRET_KEY: secret } = process.env;
    return isAdmin(me) && keyId && secret ? { kind: "demo", keyId, secret } : null;
  }
  return data.token_enc ? { kind: "oauth", token: decrypt(data.token_enc) } : null;
}

async function call<T>(me: Me, creds: Creds, base: string, path: string, init: RequestInit = {}): Promise<T> {
  const auth: Record<string, string> = creds.kind === "oauth"
    ? { Authorization: `Bearer ${creds.token}` }
    : { "APCA-API-KEY-ID": creds.keyId, "APCA-API-SECRET-KEY": creds.secret };
  let res: Response;
  try {
    res = await fetch(base + path, {
      ...init,
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
      headers: { ...auth, "Content-Type": "application/json", ...init.headers },
    });
  } catch {
    throw new AlpacaError(0, "Alpaca did not respond. Nothing was changed; try again in a moment.");
  }
  if (res.status === 401 || res.status === 403) {
    if (creds.kind === "oauth" && res.status === 401)
      await createAdminClient().from("alpaca_connections").update({ status: "reconnect_required", updated_at: new Date().toISOString() }).eq("user_id", me.id);
    throw new AlpacaError(res.status, "Alpaca refused the request. Reconnect your paper account.");
  }
  if (res.status === 404) throw new AlpacaError(404, "Not found at Alpaca.");
  if (!res.ok) {
    // Alpaca error bodies are { code, message }; never echo headers or tokens
    const body = (await res.json().catch(() => null)) as { message?: string } | null;
    throw new AlpacaError(res.status, body?.message ? `Alpaca: ${body.message}` : `Alpaca returned an error (${res.status}).`);
  }
  return (res.status === 204 ? null : await res.json()) as T;
}

export type Account = { cash: string; equity: string; buying_power: string; last_equity: string; status: string };
export type Position = { symbol: string; qty: string; side: string; asset_class: string; avg_entry_price: string; current_price: string; market_value: string; unrealized_pl: string; unrealized_plpc: string };
export type Order = { id: string; client_order_id: string; symbol: string; side: string; type: string; qty: string | null; filled_qty: string; filled_avg_price: string | null; limit_price: string | null; status: string; submitted_at: string; asset_class: string };
export type AlpacaAsset = { symbol: string; name: string; class: string; exchange: string; status: string; tradable: boolean };

export function alpaca(me: Me, creds: Creds) {
  const t = <T,>(path: string, init?: RequestInit) => call<T>(me, creds, PAPER, path, init);
  return {
    account: () => t<Account>("/v2/account"),
    positions: () => t<Position[]>("/v2/positions"),
    position: (symbol: string) => t<Position>(`/v2/positions/${encodeURIComponent(symbol)}`).catch((e) => {
      if (e instanceof AlpacaError && e.status === 404) return null;
      throw e;
    }),
    orders: () => t<Order[]>("/v2/orders?status=all&limit=200&direction=desc"),
    orderByClientId: (id: string) => t<Order>(`/v2/orders:by_client_order_id?client_order_id=${encodeURIComponent(id)}`).catch((e) => {
      if (e instanceof AlpacaError && e.status === 404) return null;
      throw e;
    }),
    asset: (symbol: string) => t<AlpacaAsset>(`/v2/assets/${encodeURIComponent(symbol)}`),
    submit: (o: { symbol: string; qty: number; side: "buy" | "sell"; type: "market" | "limit"; limit_price?: number; client_order_id: string }) =>
      t<Order>("/v2/orders", {
        method: "POST",
        body: JSON.stringify({ ...o, qty: String(o.qty), limit_price: o.limit_price?.toFixed(2), time_in_force: "day", extended_hours: false }),
      }),
    cancel: (id: string) => t<null>(`/v2/orders/${encodeURIComponent(id)}`, { method: "DELETE" }),
    /** Latest IEX trade price (paper-only accounts are entitled to IEX data). */
    lastPrice: async (symbol: string) => {
      const r = await call<{ trade?: { p: number; t: string } }>(me, creds, DATA, `/v2/stocks/${encodeURIComponent(symbol)}/trades/latest?feed=iex`).catch(() => null);
      return r?.trade ? { price: r.trade.p, at: r.trade.t } : null;
    },
  };
}
