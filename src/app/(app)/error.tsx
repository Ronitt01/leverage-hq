"use client";
import { Button } from "@/components/ui";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="max-w-xl border-l-2 border-red py-2 pl-5">
      <p className="label mb-2 text-bone">Something went wrong</p>
      <h1 className="text-2xl">This page couldn’t load.</h1>
      <p className="mt-3 text-muted">{error.message || "An unexpected error occurred."} If it keeps happening, tell a club admin{error.digest ? ` and quote ${error.digest}` : ""}.</p>
      <div className="mt-6"><Button onClick={reset}>Try again</Button></div>
    </div>
  );
}
