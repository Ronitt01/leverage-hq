"use client";
import { useSyncExternalStore } from "react";

const subscribe = (tick: () => void) => {
  const id = setInterval(tick, 1000);
  return () => clearInterval(id);
};
const seconds = () => Math.floor(Date.now() / 1000);
const pad = (n: number) => String(n).padStart(2, "0");

/** Time left until `to` (ms). Empty on the server, so hydration never mismatches. */
export function Countdown({ to }: { to: number }) {
  const now = useSyncExternalStore(subscribe, seconds, () => null);
  if (now == null) return <span className="num">–</span>;
  const left = Math.max(0, Math.floor(to / 1000) - now);
  const d = Math.floor(left / 86_400);
  return <span className="num" role="timer">{d ? `${d}d ` : ""}{Math.floor((left % 86_400) / 3600)}h {pad(Math.floor((left % 3600) / 60))}m{d ? "" : ` ${pad(left % 60)}s`}</span>;
}
