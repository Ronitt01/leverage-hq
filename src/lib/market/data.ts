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
