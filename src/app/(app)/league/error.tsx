"use client";
import { Button, Notice } from "@/components/ui";

export default function LeagueError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="flex max-w-lg flex-col gap-4">
      <h1 className="text-2xl">The Skill League didn’t load</h1>
      <Notice tone="error">Something went wrong fetching challenges or scores. Your submissions are safe.</Notice>
      <div><Button onClick={reset}>Try again</Button></div>
    </div>
  );
}
