"use client";
import { useEffect } from "react";
import { Button, Notice, Skeleton } from "@/components/ui";

/** Error boundary body for Knowledge, Projects and Events. */
export function SectionError({ error, retry, what }: { error: unknown; retry: () => void; what: string }) {
  useEffect(() => console.error(error), [error]);
  return (
    <div className="flex max-w-xl flex-col gap-4">
      <Notice tone="error">We couldn’t load {what}. Check your connection and try again.</Notice>
      <div><Button variant="secondary" onClick={() => retry()}>Try again</Button></div>
    </div>
  );
}

export function SectionLoading({ title }: { title: string }) {
  return (
    <div aria-busy="true">
      <p className="label mb-2">{title}</p>
      <div className="mb-10 h-10 w-64 bg-raise" />
      <Skeleton lines={6} />
    </div>
  );
}
