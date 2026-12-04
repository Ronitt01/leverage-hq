// The replay clock: four sim days per real day, in 3-hour slots from 09:00 to 21:00 IST.
// A sim day runs 09:15-15:30 (375 sim minutes) squeezed into its 180-minute slot.
// Pure functions so the server, the browser and the checks all agree. Mirrors public.market_completed_day().

export type Clock = {
  total_days: number;
  anchor_date: string | null;
  anchor_day: number | null;
  paused_day: number | null;
  paused_minute: number | null;
  start_day: number | null; // first day of the current run; earlier days are history, never played
};
export type MarketStatus = "unstarted" | "pre" | "open" | "closed" | "paused" | "ended";
export type MarketNow = {
  status: MarketStatus;
  day: number; // the day being played, or the last one played when closed
  minute: number; // sim minutes since 09:15, 0..375
  completed: number; // last day that has fully finished
  nextChange: number | null; // epoch ms of the next open or close
};

export const DAY_MINUTES = 375;
export const SQUARE_OFF_MINUTE = 365; // 15:20
const SLOT = 180;
const OPEN = 540; // 09:00 IST in minutes
const CLOSE = 1260; // 21:00 IST
const IST = 330 * 60_000;
const DAY_MS = 86_400_000;

const istDayNum = (ms: number) => Math.floor((ms + IST) / DAY_MS);
const istMins = (ms: number) => (((ms + IST) % DAY_MS) + DAY_MS) % DAY_MS / 60_000;
const dateNum = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / DAY_MS);
const numDate = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10);
const atIst = (dn: number, mins: number) => dn * DAY_MS + mins * 60_000 - IST;

/** Real IST date and slot (0-3) that a sim day plays in, given the current anchor. */
export function slotOf(c: Clock, day: number) {
  const off = day - c.anchor_day!;
  const n = Math.floor(off / 4);
  return { date: numDate(dateNum(c.anchor_date!) + n), slot: off - n * 4, start: atIst(dateNum(c.anchor_date!) + n, OPEN + (off - n * 4) * SLOT) };
}

// shortcut: dev-only fake-time offset so the open market can be tested outside 09:00–21:00 IST; never read in production
const DEV_OFFSET = process.env.NODE_ENV === "production" ? 0 : Number(process.env.MARKET_CLOCK_OFFSET_MS ?? 0);
export const clockMs = () => Date.now() + DEV_OFFSET;

export function marketNow(c: Clock, ms = clockMs()): MarketNow {
  if (c.anchor_date == null || c.anchor_day == null || c.total_days < 1) return { status: "unstarted", day: 0, minute: 0, completed: 0, nextChange: null };
  if (c.paused_day != null) {
    const day = Math.min(c.paused_day, c.total_days);
    return { status: "paused", day, minute: c.paused_minute ?? DAY_MINUTES, completed: day, nextChange: null };
  }
  const dn = istDayNum(ms);
  const mins = istMins(ms);
  const base = c.anchor_day + 4 * (dn - dateNum(c.anchor_date));
  let day: number, minute: number, next: number, open = false;
  if (mins < OPEN) {
    [day, minute, next] = [base - 1, DAY_MINUTES, atIst(dn, OPEN)];
  } else if (mins >= CLOSE) {
    [day, minute, next] = [base + 3, DAY_MINUTES, atIst(dn + 1, OPEN)];
  } else {
    const k = Math.floor((mins - OPEN) / SLOT);
    [day, minute, next, open] = [base + k, ((mins - OPEN - k * SLOT) * DAY_MINUTES) / SLOT, atIst(dn, OPEN + (k + 1) * SLOT), true];
  }
  if (day > c.total_days) return { status: "ended", day: c.total_days, minute: DAY_MINUTES, completed: c.total_days, nextChange: null };
  const start = Math.max(1, c.start_day ?? 1);
  if (day < start) {
    const next = slotOf(c, start).start;
    return start === 1 ? { status: "pre", day: 0, minute: 0, completed: 0, nextChange: next } : { status: "closed", day: start - 1, minute: DAY_MINUTES, completed: start - 1, nextChange: next };
  }
  return { status: open ? "open" : "closed", day, minute, completed: open ? day - 1 : day, nextChange: next };
}

/** Anchor that makes `day` open at the next slot boundary after `ms`. */
export function anchorForNextSlot(day: number, ms = clockMs()) {
  const dn = istDayNum(ms);
  const mins = istMins(ms);
  let at = { dn, k: 0 };
  if (mins >= CLOSE) at = { dn: dn + 1, k: 0 };
  else if (mins >= OPEN) {
    const k = Math.floor((mins - OPEN) / SLOT) + 1;
    at = k > 3 ? { dn: dn + 1, k: 0 } : { dn, k };
  }
  return { anchor_date: numDate(at.dn), anchor_day: day - at.k, starts: atIst(at.dn, OPEN + at.k * SLOT) };
}

/** "11:42" for a sim minute. */
export function simTime(minute: number) {
  const m = 555 + Math.min(DAY_MINUTES, Math.max(0, Math.floor(minute)));
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}
