"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, ButtonLink, Notice, Tag, cx } from "@/components/ui";
import { MiniChart } from "../mini-chart";
import { submitChart } from "../actions";

type Bar = { o: number; h: number; l: number; c: number };
type Item = { bars: Bar[]; after?: Bar[]; up?: boolean | null; move?: number };
type Call = "up" | "down";

export function ChartCallGame({ items, result }: { items: Item[]; result: { picks: Call[]; score: number } | null }) {
  const router = useRouter();
  const [picks, setPicks] = useState<(Call | null)[]>(() => items.map(() => null));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const ready = picks.every(Boolean);

  const lockIn = () => start(async () => {
    setError(null);
    const r = await submitChart(picks);
    if (r.error) setError(r.error);
    else router.refresh();
  });

  return (
    <div className="flex flex-col gap-6">
      {result && (
        <div className="flex flex-wrap items-end justify-between gap-4 border border-line p-5">
          <p>
            <span className="label block">Today’s score</span>
            <span className="num text-4xl font-bold text-orange">{result.score}</span><span className="num text-xl text-muted"> / {items.length}</span>
          </p>
          <ButtonLink href="/fun" variant="secondary">Back to Fun Floor</ButtonLink>
        </div>
      )}

      <ol className="grid gap-px border border-line bg-line md:grid-cols-2 xl:grid-cols-3">
        {items.map((it, i) => {
          const mine = result ? result.picks[i] : picks[i];
          const right = result && (it.up === null || (mine === "up") === it.up);
          return (
            <li key={i} className="flex flex-col gap-3 bg-night p-4 md:last:col-span-2">
              <div className="flex items-center justify-between gap-3">
                <span className="label">Chart {i + 1}</span>
                {result && <Tag tone={right ? "orange" : "red"}>{right ? "Right" : "Wrong"}</Tag>}
              </div>
              <MiniChart bars={it.bars} after={it.after} label={`Chart ${i + 1}: 60 trading days, rebased to 100${it.after ? ", with the next 5 days in orange" : ""}`} />
              {result ? (
                <p className="text-sm">
                  You said <strong className="text-bone">{mine === "up" ? "higher" : "lower"}</strong>. Five days later it was{" "}
                  <strong className={(it.move ?? 0) >= 0 ? "text-bone" : "text-red"}>{(it.move ?? 0) >= 0 ? "up" : "down"} {Math.abs((it.move ?? 0) * 100).toFixed(1)}%</strong>.
                </p>
              ) : (
                <div role="group" aria-label={`Your call for chart ${i + 1}`} className="grid grid-cols-2 gap-2">
                  {(["up", "down"] as const).map((c) => (
                    <button key={c} type="button" aria-pressed={picks[i] === c} onClick={() => setPicks((p) => p.map((x, j) => (j === i ? c : x)))}
                      className={cx("min-h-11 border font-display text-sm font-semibold uppercase tracking-[0.08em] transition-colors duration-150",
                        picks[i] === c ? (c === "up" ? "border-bone bg-bone text-ink" : "border-red-fill bg-red-fill text-bone") : "border-line text-muted hover:text-bone")}>
                      {c === "up" ? "Higher ▲" : "Lower ▼"}
                    </button>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ol>

      {!result && (
        <div className="flex flex-wrap items-center gap-4">
          <Button onClick={lockIn} disabled={!ready || pending}>{pending ? "Locking in…" : "Lock in my calls"}</Button>
          <p className="text-sm text-muted">{ready ? "One go per day. Calls can’t be changed after this." : `${picks.filter(Boolean).length} of ${items.length} called`}</p>
        </div>
      )}
      {error && !result && <Notice tone="error">{error}</Notice>}
    </div>
  );
}
