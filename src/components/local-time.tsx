"use client";
import { useSyncExternalStore } from "react";

const FORMATS = {
  datetime: { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" },
  date: { day: "numeric", month: "short" },
  time: { hour: "numeric", minute: "2-digit" },
  relative: { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" },
} as const;

const noop = () => () => {};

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
  // server snapshot = 0 → UTC fallback on the server and during hydration; the client value afterwards
  const now = useSyncExternalStore(noop, () => Date.now(), () => 0);
  const text = now
    ? format(iso, kind, now)
    : new Intl.DateTimeFormat("en", { ...FORMATS[kind === "relative" ? "date" : kind], timeZone: "UTC" }).format(new Date(iso));
  return <time dateTime={iso} className={className} suppressHydrationWarning>{text}</time>;
}
