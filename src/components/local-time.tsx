"use client";
import { useSyncExternalStore } from "react";

const FORMATS = {
  datetime: { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" },
  date: { day: "numeric", month: "short" },
  time: { hour: "numeric", minute: "2-digit" },
  relative: { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" },
} as const;

// One shared clock: a stable snapshot for React that ticks each minute, so "5m ago" stays current.
let now = 0;
const subscribe = (onChange: () => void) => {
  const id = setInterval(() => { now = Date.now(); onChange(); }, 60_000);
  return () => clearInterval(id);
};
const getNow = () => (now ||= Date.now());

function format(iso: string, kind: keyof typeof FORMATS, now: number) {
  const d = new Date(iso);
  if (kind === "relative") {
    const mins = Math.round((now - d.getTime()) / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins}m ago`;
    if (mins < 60 * 24) return `${Math.round(mins / 60)}h ago`;
  }
  return new Intl.DateTimeFormat(undefined, FORMATS[kind]).format(d);
}

/** Renders a timestamp in the viewer's own timezone (the server may run in UTC). */
export function LocalTime({ iso, format: kind = "datetime", className }: { iso: string; format?: keyof typeof FORMATS; className?: string }) {
  // 0 on the server and during hydration (UTC fallback), the shared clock afterwards
  const t = useSyncExternalStore(subscribe, getNow, () => 0);
  const text = t
    ? format(iso, kind, t)
    : new Intl.DateTimeFormat("en", { ...FORMATS[kind === "relative" ? "date" : kind], timeZone: "UTC" }).format(new Date(iso));
  return <time dateTime={iso} className={className} suppressHydrationWarning>{text}</time>;
}
