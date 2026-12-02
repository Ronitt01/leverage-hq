"use client";
import { Button, Notice } from "@/components/ui";

export default function NewsError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="flex max-w-lg flex-col gap-4">
      <h1 className="text-2xl">News & Calendar didn’t load</h1>
      <Notice tone="error">Something went wrong building this page. Outside feeds can be flaky; try again in a moment.</Notice>
      <div><Button onClick={reset}>Try again</Button></div>
    </div>
  );
}
