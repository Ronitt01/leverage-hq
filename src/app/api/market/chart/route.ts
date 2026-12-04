import { NextResponse, type NextRequest } from "next/server";
import { getMe } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/server";
import { getNow, loadDay } from "@/lib/market/data";
import { candlesSoFar, indexAt, sessionSoFar } from "@/lib/market/prices";

// Chart data for one stock (id) or Leverage 100 (id=0). Time is fake epoch seconds:
// day N = N * 86400, and 5-minute bars add slot * 300, so the chart can label them "Day N" / "11:40".
const RANGES: Record<string, number> = { "1m": 21, "6m": 126, "1y": 252, "5y": 1260, all: 100000 };

export async function GET(req: NextRequest) {
  if (!(await getMe())) return NextResponse.json({ error: "Sign in" }, { status: 401 });
  const id = Number(req.nextUrl.searchParams.get("id"));
  const range = req.nextUrl.searchParams.get("range") ?? "1d";
  if (!Number.isInteger(id) || id < 0 || (range !== "1d" && !RANGES[range])) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const { now } = await getNow();
  if (now.day < 1) return NextResponse.json({ bars: [] });
  const live = now.status === "open" || now.status === "paused";
  const d = await loadDay(now.day);
  const t = (day: number, slot = 0) => day * 86400 + slot * 300;

  if (range === "1d") {
    if (id === 0) {
      const bars = [];
      for (let s = 0; s * 5 < Math.min(375, now.minute); s++) bars.push({ t: t(now.day, s), c: indexAt(d, Math.min((s + 1) * 5, now.minute)) });
      return json({ bars, line: true });
    }
    return json({ bars: candlesSoFar(d, id - 1, now.minute).map((b) => ({ t: t(now.day, b.slot), o: b.o, h: b.h, l: b.l, c: b.c, v: b.v })) });
  }

  // past days come from the database, capped at the last finished day; today is added from the day file
  const db = createAdminClient();
  const from = Math.max(1, now.completed - RANGES[range] + 1);
  const bars: { t: number; o?: number; h?: number; l?: number; c: number; v?: number }[] = [];
  for (let off = 0; ; off += 1000) {
    const q = id === 0
      ? db.from("market_index_daily").select("day, o, h, l, c").gte("day", from).lte("day", now.completed)
      : db.from("market_daily").select("day, o, h, l, c, v").eq("instrument_id", id).gte("day", from).lte("day", now.completed);
    const { data, error } = await q.order("day").range(off, off + 999);
    if (error) throw error;
    for (const r of data ?? []) bars.push({ t: t(r.day), o: Number(r.o), h: Number(r.h), l: Number(r.l), c: Number(r.c), v: "v" in r ? Number(r.v) : undefined });
    if ((data?.length ?? 0) < 1000) break;
  }
  if (live && now.day > now.completed) {
    if (id === 0) bars.push({ t: t(now.day), c: indexAt(d, now.minute) });
    else {
      const s = sessionSoFar(d, id - 1, now.minute);
      if (s) bars.push({ t: t(now.day), o: s.open, h: s.high, l: s.low, c: s.last, v: s.volume });
    }
  }
  return json({ bars, line: id === 0 });
}

const json = (b: object) => NextResponse.json(b, { headers: { "Cache-Control": "no-store" } });
