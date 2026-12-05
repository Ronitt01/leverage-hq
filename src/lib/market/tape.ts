import "server-only";
import { getInstruments, getNow, loadDay } from "./data";
import { board } from "./prices";

/** The ticker tape: Leverage 100, then the day's biggest moves so far. Empty before the replay starts. */
export async function tapeItems(n = 12): Promise<{ code: string; change: number }[]> {
  const { now } = await getNow();
  if (now.day < 1) return [];
  const [d, insts] = await Promise.all([loadDay(now.day).catch(() => null), getInstruments()]);
  if (!d) return [];
  const { index, q } = board(d, now.minute);
  const moves = insts.flatMap((i) => {
    const s = q[i.id];
    return s && s[1] ? [{ code: i.code, change: (s[0] / s[1] - 1) * 100 }] : [];
  }).sort((a, b) => Math.abs(b.change) - Math.abs(a.change)).slice(0, n);
  return [{ code: "Leverage 100", change: index.prev ? (index.value / index.prev - 1) * 100 : 0 }, ...moves];
}
