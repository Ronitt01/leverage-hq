"use client";
import { useState, useTransition } from "react";
import { Button, ButtonLink, Notice, Tag, cx } from "@/components/ui";
import { answerHilo, type HiloAnswer, type HiloSide } from "../actions";

type Pair = { metric: "return" | "value" | "price"; a: HiloSide; b: HiloSide };
const question = (metric: Pair["metric"], span: number) =>
  metric === "value" ? "Which trades more money on an average day?" : metric === "price" ? "Which costs more per share?" : `Which had the bigger return over ${span >= 252 ? "the past year" : `the last ${span} trading days`}?`;
const crore = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });
const rupees = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmt = (metric: Pair["metric"], v: number) =>
  metric === "return" ? `${v >= 0 ? "+" : ""}${(v * 100).toFixed(1)}%` : metric === "price" ? `₹${rupees.format(v / 100)}` : `₹${crore.format(v / 1e7)} Cr`;

export function HigherLowerGame({ step: first, finished, pair: firstPair, span }: { step: number; finished: number | null; pair: Pair | null; span: number }) {
  const [step, setStep] = useState(first);
  const [pair, setPair] = useState(firstPair);
  const [shown, setShown] = useState<(HiloAnswer & { choice: "a" | "b" }) | null>(null);
  const [over, setOver] = useState<number | null>(finished);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const choose = (choice: "a" | "b") => start(async () => {
    setError(null);
    const r = await answerHilo(step, choice);
    if (r.error) return setError(r.error);
    setShown({ ...(r as HiloAnswer), choice });
  });
  const next = () => {
    if (!shown) return;
    if (shown.done) setOver(shown.score);
    else { setPair(shown.next); setStep(step + 1); }
    setShown(null);
  };

  if (over !== null && !shown) {
    return (
      <div className="flex flex-col items-start gap-4 border border-line p-6">
        <span className="label">Today’s run</span>
        <p><span className="num text-5xl font-bold text-orange">{over}</span> <span className="text-xl text-muted">in a row</span></p>
        <p className="text-muted">{over >= 20 ? "A perfect run. Nobody can beat that today." : "A new pair of companies tomorrow."}</p>
        <ButtonLink href="/fun" variant="secondary">Back to Fun Floor</ButtonLink>
      </div>
    );
  }
  if (!pair) return null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h2 className="text-xl md:text-2xl">{question(pair.metric, span)}</h2>
        <p className="label">Round {step + 1} · streak <span className="num text-orange">{step}</span></p>
      </div>
      <div className="grid gap-px border border-line bg-line sm:grid-cols-2" role="group" aria-label="Pick a company">
        {(["a", "b"] as const).map((k) => {
          const s = pair[k];
          const picked = shown?.choice === k;
          const value = shown ? (k === "a" ? shown.a : shown.b) : null;
          return (
            <button key={k} type="button" disabled={pending || !!shown} onClick={() => choose(k)}
              className={cx("flex min-h-40 flex-col items-start justify-between gap-4 bg-night p-6 text-left transition-colors duration-150 enabled:hover:bg-raise",
                picked && (shown!.correct ? "outline outline-2 -outline-offset-2 outline-orange" : "outline outline-2 -outline-offset-2 outline-red"))}>
              <span>
                <span className="block font-display text-2xl font-semibold">{s.code}</span>
                <span className="block text-muted">{s.name}</span>
              </span>
              <span className="flex w-full flex-wrap items-end justify-between gap-2">
                <Tag>{s.sector}</Tag>
                {value !== null && <span className="num text-2xl font-bold">{fmt(pair.metric, value)}</span>}
              </span>
            </button>
          );
        })}
      </div>
      {shown && (
        <div className="flex flex-wrap items-center gap-4" aria-live="polite">
          <p className={shown.correct ? "text-bone" : "text-red"}>{shown.correct ? (shown.done ? "Right, and that’s every round." : "Right!") : "Not this time."}</p>
          <Button onClick={next} autoFocus>{shown.done ? "See my score" : "Next pair"}</Button>
        </div>
      )}
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}
