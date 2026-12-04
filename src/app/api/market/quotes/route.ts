import { NextResponse } from "next/server";
import { getMe } from "@/lib/auth";
import { getNow, loadDay } from "@/lib/market/data";
import { board } from "@/lib/market/prices";
import { clockMs } from "@/lib/market/clock";

// Live board: every stock's price as of this moment of the sim day. Never anything later.
export async function GET() {
  if (!(await getMe())) return NextResponse.json({ error: "Sign in" }, { status: 401 });
  const { now } = await getNow();
  const live = now.day >= 1 ? board(await loadDay(now.day), now.minute) : { index: null, q: {} };
  return NextResponse.json({ now, left: now.nextChange && now.nextChange - clockMs(), ...live }, { headers: { "Cache-Control": "no-store" } });
}
