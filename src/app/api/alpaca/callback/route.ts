import { timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { getMe } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/server";
import { audit } from "@/lib/server";
import { canUseTrading, encrypt, missingEnv, redirectUri, TOKEN_URL } from "@/app/(app)/trading/_lib/alpaca";

const back = (req: NextRequest, status: string) => NextResponse.redirect(new URL(`/trading?connect=${status}`, req.url));

// Alpaca OAuth callback: validates state, exchanges the code server-side, stores the token encrypted.
export async function GET(req: NextRequest) {
  const me = await getMe();
  if (!me) return NextResponse.redirect(new URL("/login", req.url));

  const jar = await cookies();
  const saved = jar.get("alpaca_oauth_state")?.value ?? "";
  jar.delete({ name: "alpaca_oauth_state", path: "/api/alpaca" });

  const p = req.nextUrl.searchParams;
  if (p.get("error")) return back(req, "denied");
  const code = p.get("code");
  const expected = Buffer.from(`${p.get("state") ?? ""}.${me.id}`);
  const actual = Buffer.from(saved);
  if (!code || !saved || expected.length !== actual.length || !timingSafeEqual(expected, actual)) return back(req, "invalid");
  if (!(await canUseTrading(me)) || missingEnv().oauth.length) return back(req, "unavailable");

  let token: string | undefined;
  try {
    const res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        client_id: process.env.ALPACA_CLIENT_ID!,
        client_secret: process.env.ALPACA_CLIENT_SECRET!,
        redirect_uri: redirectUri(),
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) token = ((await res.json()) as { access_token?: string }).access_token;
  } catch {
    // network failure: fall through to the failed state; never log the code or secret
  }
  if (!token) return back(req, "failed");

  const now = new Date().toISOString();
  await createAdminClient().from("alpaca_connections").upsert({
    user_id: me.id, mode: "oauth", token_enc: encrypt(token), status: "connected", connected_at: now, updated_at: now,
  });
  await audit(me.id, "trading.connect", { type: "user", id: me.id });
  return back(req, "ok");
}
