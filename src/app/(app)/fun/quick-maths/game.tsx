"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Notice, cx } from "@/components/ui";
import { startMaths, submitMaths } from "../actions";

export function MathsStart({ seconds }: { seconds: number }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col items-start gap-4 border border-line p-6">
      <p className="text-lg">Five questions, {seconds} seconds. The clock starts when you press Start and keeps running if you leave the page.</p>
      <Button disabled={pending} onClick={() => start(async () => {
        const r = await startMaths();
        if (r.error) setError(r.error);
        else router.refresh();
      })}>{pending ? "Starting…" : "Start"}</Button>
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}

export function MathsForm({ questions, endsAt }: { questions: { prompt: string; unit: string }[]; endsAt: number }) {
  const router = useRouter();
  const [answers, setAnswers] = useState(() => questions.map(() => ""));
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const sent = useRef(false);
  const left = Math.max(0, Math.ceil((endsAt - now) / 1000));

  const send = (list: string[]) => {
    if (sent.current) return;
    sent.current = true;
    start(async () => {
      const r = await submitMaths(list);
      if (r.error) { sent.current = false; setError(r.error); }
      else router.refresh();
    });
  };

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);
  // time's up: send whatever is filled in
  const latest = useRef(answers);
  useEffect(() => { latest.current = answers; }, [answers]);
  useEffect(() => {
    const id = setTimeout(() => send(latest.current), Math.max(0, endsAt - Date.now()));
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- schedule once for the fixed deadline
  }, [endsAt]);

  return (
    <form className="flex flex-col gap-6" onSubmit={(e) => { e.preventDefault(); send(answers); }}>
      <div className="sticky top-16 z-10 flex items-center justify-between gap-4 border border-line bg-night px-4 py-3 md:top-4">
        <span className="label">Time left</span>
        <span role="timer" aria-live="off" className={cx("num text-3xl font-bold", left <= 10 ? "text-red" : "text-orange")}>{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</span>
      </div>
      <ol className="flex flex-col gap-5">
        {questions.map((q, i) => (
          <li key={i} className="flex flex-col gap-2">
            <label htmlFor={`q${i}`} className="max-w-2xl"><span className="label mr-2">Q{i + 1}</span>{q.prompt}</label>
            <div className="flex items-center gap-2">
              <input id={`q${i}`} name={`q${i}`} inputMode="decimal" autoComplete="off" autoFocus={i === 0} value={answers[i]} disabled={left === 0 || pending}
                onChange={(e) => setAnswers((a) => a.map((x, j) => (j === i ? e.target.value : x)))} className="field w-48" />
              <span className="text-muted">{q.unit}</span>
            </div>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-4">
        <Button type="submit" disabled={pending || left === 0}>{pending ? "Checking…" : "Submit answers"}</Button>
        <p className="text-sm text-muted">One go per day. When the clock hits zero, what you’ve typed is sent.</p>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
    </form>
  );
}
