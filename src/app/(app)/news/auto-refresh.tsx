"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Re-renders the page on a timer while it's on screen, so new headlines appear without a reload.
 *  The feeds themselves are cached on the server, so this never hits the news sites directly. */
export function AutoRefresh({ everyMs }: { everyMs: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, everyMs);
    return () => clearInterval(id);
  }, [everyMs, router]);
  return null;
}
