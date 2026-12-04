"use client";
import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";

const TICK_S = 15;
const IDLE_MS = 5 * 60_000; // no input for 5 minutes = away, even with the tab open
const INPUT = ["pointerdown", "pointermove", "keydown", "scroll", "wheel", "touchstart"] as const;

/** Counts time the app is visible and in use, and reports it for Admin → Usage. Renders nothing. */
export function UsageTracker() {
  useEffect(() => {
    const supabase = createClient();
    let lastInput = Date.now();
    let pending = 0;
    const seen = () => { lastInput = Date.now(); };
    // shortcut: up to 15 s of a closing tab's time is lost; send it with fetch keepalive if that matters
    const send = () => {
      if (!pending) return;
      const s = pending;
      pending = 0;
      supabase.rpc("track_activity", { p_seconds: s }).then(({ error }) => { if (error) pending += s; }); // retry with the next batch
    };
    const tick = setInterval(() => {
      if (document.visibilityState === "visible" && Date.now() - lastInput < IDLE_MS) pending += TICK_S;
      if (pending >= 60) send();
    }, TICK_S * 1000);
    const onVisibility = () => { if (document.visibilityState === "hidden") send(); else seen(); };

    INPUT.forEach((e) => window.addEventListener(e, seen, { passive: true }));
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(tick);
      send();
      INPUT.forEach((e) => window.removeEventListener(e, seen));
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);
  return null;
}
