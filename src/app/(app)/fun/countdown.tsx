"use client";
import { useSyncExternalStore } from "react";

const subscribe = (tick: () => void) => {
  const id = setInterval(tick, 1000);
  return () => clearInterval(id);
};
const seconds = () => Math.floor(Date.now() / 1000);
const pad = (n: number) => String(n).padStart(2, "0");

/** Time until midnight IST, when the next games open. Empty on the server, so hydration never mismatches. */
export function NextGames() {
  const now = useSyncExternalStore(subscribe, seconds, () => null);
  if (now == null) return <span className="num">–</span>;
  const left = 86_400 - ((now + 19_800) % 86_400); // IST is UTC+5:30
  return <span className="num" role="timer">{Math.floor(left / 3600)}h {pad(Math.floor((left % 3600) / 60))}m {pad(left % 60)}s</span>;
}
