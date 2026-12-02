"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Button, Field, Select } from "@/components/ui";

/** Re-renders the channel when anyone posts, deletes, pins or reacts (RLS filters what arrives). */
export function Live({ channelId }: { channelId: string }) {
  const router = useRouter();
  useEffect(() => {
    const sb = createClient();
    let t: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      clearTimeout(t);
      t = setTimeout(() => router.refresh(), 250);
    };
    const sub = sb
      .channel(`community:${channelId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "messages", filter: `channel_id=eq.${channelId}` }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "reactions" }, refresh)
      .subscribe();
    return () => {
      clearTimeout(t);
      sb.removeChannel(sub);
    };
  }, [channelId, router]);
  return null;
}

/** Scrollable message region that sticks to the newest message. */
export function ScrollToEnd({ watch, className, label, children }: { watch: string; className?: string; label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [watch]);
  return (
    <div ref={ref} role="region" aria-label={label} tabIndex={0} className={className}>
      {children}
    </div>
  );
}

/** Mobile channel picker (the desktop list is hidden below md). */
export function ChannelSelect({ channels, current }: { channels: { id: string; label: string }[]; current: string }) {
  const router = useRouter();
  return (
    <Field label="Channel" name="channel" className="mb-6 md:hidden">
      <Select name="channel" value={current} onChange={(e) => router.push(`/community/${e.target.value}`)}>
        {channels.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
      </Select>
    </Field>
  );
}

/** Error state shared by the community, notifications and profile routes. */
export function RouteError({ error, reset, what }: { error: Error; reset: () => void; what: string }) {
  return (
    <div role="alert" className="border-l-2 border-red bg-raise px-5 py-6">
      <p className="label text-bone">Something went wrong</p>
      <p className="mt-2">{error.message && error.message.length < 160 ? error.message : `We couldn’t load ${what}.`}</p>
      <div className="mt-4"><Button variant="secondary" small onClick={reset}>Try again</Button></div>
    </div>
  );
}
