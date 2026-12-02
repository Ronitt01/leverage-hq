"use client";
import { RouteError } from "@/components/community-client";

export default function Error({ error, reset }: { error: Error; reset: () => void }) {
  return <RouteError error={error} reset={reset} what="your notifications" />;
}
