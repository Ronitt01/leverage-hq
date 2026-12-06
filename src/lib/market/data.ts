import "server-only";
import { gunzipSync } from "node:zlib";
import { createAdminClient } from "@/lib/supabase/server";
import { marketNow, type Clock } from "./clock";
import { parseDay, type DayData } from "./prices";
import type { ChargeConfig } from "./charges";

// Day files hold the whole day, future minutes included, so they never leave the server.
const days = new Map<number, Promise<DayData>>();
export function loadDay(day: number): Promise<DayData> {
  let p = days.get(day);
  if (!p) {
    p = (async () => {
      const { data, error } = await createAdminClient().storage.from("market").download(`days/${String(day).padStart(4, "0")}.bin.gz`);
      if (error || !data) throw new Error(`Market data for Day ${day} is missing. Ask an admin to load it.`);
      return parseDay(gunzipSync(Buffer.from(await data.arrayBuffer())));
    })();
    p.catch(() => days.delete(day));
    days.set(day, p);
    if (days.size > 8) days.delete(days.keys().next().value!);
  }
  return p;
}

/** Every row of a query, 1000 at a time. */
export async function all<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const out: T[] = [];
  for (let off = 0; ; off += 1000) {
    const { data, error } = await page(off, off + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if ((data?.length ?? 0) < 1000) return out;
  }
}

export type Instrument = { id: number; code: string; name: string; sector: string; first_day: number };
let instruments: Promise<Instrument[]> | null = null;
export function getInstruments() {
  if (!instruments) {
    instruments = Promise.resolve(createAdminClient().from("market_instruments").select("id, code, name, sector, first_day").order("code"))
      .then(({ data, error }) => {
        if (error) throw error;
        if (!data?.length) instruments = null; // not loaded yet: look again next time
        return data ?? [];
      });
    instruments.catch(() => (instruments = null));
  }
  return instruments;
}

export async function getClock() {
  const { data, error } = await createAdminClient().from("market_clock").select("total_days, anchor_date, anchor_day, paused_day, paused_minute, start_day").single();
  if (error) throw error;
  return { ...data, paused_minute: data.paused_minute == null ? null : Number(data.paused_minute) } as Clock;
}

export type Rules = { starting_cash: number; loan_limit: number; loan_rate_pct: number; mis_leverage: number };
export async function getConfig() {
  const { data } = await createAdminClient().from("app_settings").select("key, value").in("key", ["market_rules", "market_charges"]);
  const get = (k: string) => data?.find((r) => r.key === k)?.value;
  const r = get("market_rules") as Rules;
  // settings are in rupees; the engine works in paise
  return {
    rules: { ...r, starting_cash: r.starting_cash * 100, loan_limit: r.loan_limit * 100 },
    charges: get("market_charges") as ChargeConfig,
  };
}

export async function getNow() {
  const clock = await getClock();
  return { clock, now: marketNow(clock) };
}

let vol: { day: number; p: Promise<Record<number, number>> } | null = null;
/** Average shares traded a day over the 20 finished days up to `completed`, for spotting unusual volume. */
export function avgVolume(completed: number) {
  if (vol?.day !== completed) {
    const p = completed < 1 ? Promise.resolve({}) : all<{ instrument_id: number; v: number }>((a, b) =>
      createAdminClient().from("market_daily").select("instrument_id, v").gte("day", completed - 19).lte("day", completed).order("day").order("instrument_id").range(a, b))
      .then((rows) => {
        const sum: Record<number, [number, number]> = {};
        for (const r of rows) { const s = (sum[r.instrument_id] ??= [0, 0]); s[0] += Number(r.v); s[1]++; }
        return Object.fromEntries(Object.entries(sum).map(([id, [t, n]]) => [id, t / n]));
      });
    p.catch(() => (vol = null));
    vol = { day: completed, p };
  }
  return vol.p;
}
