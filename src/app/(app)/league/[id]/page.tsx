import { notFound } from "next/navigation";
import Link from "next/link";
import { requireMe, isAdmin } from "@/lib/auth";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { ButtonLink, Field, Input, Notice, PageHeader, Panel, SectionTitle, Tag, Textarea } from "@/components/ui";
import { ActionForm } from "@/components/form";
import { LocalTime } from "@/components/local-time";
import { CHALLENGE_LABEL, fmtNum } from "@/lib/format";
import { submitChallenge } from "../actions";
import { isCorrect, type Answer, type ScoredQuestion } from "../scoring";

type Q = { id: string; position: number; prompt: string; kind: "single" | "multi" | "numeric" | "text"; options: string[]; points: number; tolerance: number };

export default async function ChallengePage({ params }: PageProps<"/league/[id]">) {
  const { id } = await params;
  const me = await requireMe();
  const db = await createClient();
  const [{ data: c }, { data: qs }, { data: subs }] = await Promise.all([
    db.from("challenges").select("id, title, type, instructions, rubric, max_points, opens_at, closes_at, max_attempts").eq("id", id).maybeSingle(),
    db.from("questions").select("id, position, prompt, kind, options, points, tolerance").eq("challenge_id", id).order("position"),
    db.from("submissions").select("id, attempt, status, auto_score, final_score, feedback, answers, response, submitted_at, score_adjustments(delta, reason)").eq("challenge_id", id).eq("user_id", me.id).order("attempt", { ascending: false }),
  ]);
  if (!c) notFound();

  const questions = (qs ?? []) as Q[];
  const now = new Date().getTime();
  const isOpen = Date.parse(c.opens_at) <= now && Date.parse(c.closes_at) > now;
  const isClosed = Date.parse(c.closes_at) <= now;
  const attempts = subs ?? [];
  const perfect = attempts.some((s) => s.final_score != null && Number(s.final_score) >= c.max_points);
  const left = perfect ? 0 : c.max_attempts - attempts.length; // full marks closes the call for you

  // correct answers are only read (service role) once the challenge has closed
  const correct: Record<string, unknown> = {};
  if (isClosed && questions.length) {
    const { data } = await createAdminClient().from("questions").select("id, correct").eq("challenge_id", id);
    (data ?? []).forEach((q) => (correct[q.id] = q.correct));
  }

  return (
    <div className="flex flex-col gap-10">
      <div>
        <Link href="/league" className="label hover:text-bone">← Skill League</Link>
        <div className="mt-4">
          <PageHeader eyebrow={CHALLENGE_LABEL[c.type as keyof typeof CHALLENGE_LABEL]} title={c.title}>
            {isAdmin(me) && <ButtonLink href={`/league/${c.id}/manage`} variant="secondary">Manage & score</ButtonLink>}
          </PageHeader>
        </div>
        <dl className="grid grid-cols-2 gap-px border border-line bg-line sm:grid-cols-4">
          <Stat label="Max points"><span className="text-orange">{c.max_points}</span></Stat>
          <Stat label={isClosed ? "Closed" : "Closes"}><LocalTime iso={c.closes_at} /></Stat>
          <Stat label="Attempts left">{Math.max(left, 0)} of {c.max_attempts}</Stat>
          <Stat label="Status">{isClosed ? "Closed" : isOpen ? "Open" : <>Opens <LocalTime iso={c.opens_at} /></>}</Stat>
        </dl>
      </div>

      <div className="grid gap-10 lg:grid-cols-[1.4fr_1fr]">
        <div className="flex flex-col gap-10">
          {c.instructions && (
            <section aria-labelledby="brief">
              <SectionTitle id="brief">Brief</SectionTitle>
              <p className="whitespace-pre-line">{c.instructions}</p>
            </section>
          )}

          <section aria-labelledby="answer">
            <SectionTitle id="answer">Your answer</SectionTitle>
            {!isOpen ? (
              <Notice tone="info">{isClosed ? "This challenge has closed. Late submissions are not accepted." : "This challenge isn’t open yet. Come back when it opens."}</Notice>
            ) : left <= 0 ? (
              <Notice tone="info">{perfect ? "Full marks. Nothing left to win here, so this call is done for you." : "You’ve used all your attempts. Your scores are listed alongside."}</Notice>
            ) : (
              <ActionForm action={submitChallenge.bind(null, c.id)} submit="Submit answers" className="flex flex-col gap-8">
                {questions.map((q, i) => <QuestionInput key={q.id} q={q} n={i + 1} />)}
                {!questions.length && (
                  <Field label="Your response" name="response" hint="Plain text. Structure it the way the rubric is scored.">
                    <Textarea name="response" rows={14} required minLength={40} maxLength={8000} />
                  </Field>
                )}
                <p className="text-sm text-muted">
                  {left === 1 ? "This is your last attempt." : `You have ${left} attempts. Your best score counts.`} Answers are checked when you submit.
                </p>
              </ActionForm>
            )}
          </section>
        </div>

        <aside className="flex flex-col gap-10">
          {c.rubric && (
            <section aria-labelledby="rubric">
              <SectionTitle id="rubric">Rubric</SectionTitle>
              <p className="whitespace-pre-line text-muted">{c.rubric}</p>
            </section>
          )}
          <section aria-labelledby="attempts">
            <SectionTitle id="attempts">Your attempts</SectionTitle>
            {attempts.length ? (
              <ul className="flex flex-col gap-4">
                {attempts.map((s) => {
                  const adj = (s.score_adjustments ?? []) as { delta: number; reason: string }[];
                  const total = s.final_score === null ? null : Number(s.final_score) + adj.reduce((a, x) => a + Number(x.delta), 0);
                  return (
                    <Panel key={s.id} as="li">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <p className="label">Attempt {s.attempt}</p>
                          <p className="text-sm text-muted"><LocalTime iso={s.submitted_at} /></p>
                        </div>
                        {total === null
                          ? <Tag>Awaiting score</Tag>
                          : <p className="text-right"><span className="num text-3xl font-bold text-orange">{fmtNum(total)}</span><span className="num text-muted"> / {c.max_points}</span></p>}
                      </div>
                      {adj.map((a, i) => <p key={i} className="mt-2 text-sm text-muted">Adjusted {a.delta > 0 ? "+" : ""}{a.delta}: {a.reason}</p>)}
                      {s.feedback && <p className="mt-3 border-l-2 border-orange pl-3 text-sm">{s.feedback}</p>}
                      {isClosed && questions.length > 0 && (
                        <ol className="mt-4 flex flex-col gap-2 border-t border-line pt-3 text-sm">
                          {questions.map((q, i) => <Review key={q.id} n={i + 1} q={q} given={(s.answers as Record<string, Answer>)?.[q.id] ?? null} correct={correct[q.id]} />)}
                        </ol>
                      )}
                    </Panel>
                  );
                })}
              </ul>
            ) : (
              <p className="text-muted">No attempts yet.</p>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="bg-night p-4">
      <dt className="label">{label}</dt>
      <dd className="num mt-1 text-lg">{children}</dd>
    </div>
  );
}

function QuestionInput({ q, n }: { q: Q; n: number }) {
  const name = `q_${q.id}`;
  const head = (
    <legend className="mb-3 flex w-full justify-between gap-4">
      <span><span className="label mr-2">Q{n}</span>{q.prompt}</span>
      <span className="num shrink-0 text-sm text-muted">{q.points} pts</span>
    </legend>
  );
  if (q.kind === "single" || q.kind === "multi") {
    return (
      <fieldset>
        {head}
        {q.kind === "multi" && <p className="mb-2 text-sm text-muted">Select all that apply. All must be right to score.</p>}
        <div className="flex flex-col gap-2">
          {q.options.map((o, i) => (
            <label key={i} className="flex min-h-11 cursor-pointer items-center gap-3 border border-line px-3 py-2 hover:border-muted has-[:checked]:border-orange">
              <input type={q.kind === "single" ? "radio" : "checkbox"} name={name} value={i} className="size-4 accent-orange" />
              <span>{o}</span>
            </label>
          ))}
        </div>
      </fieldset>
    );
  }
  return (
    <fieldset>
      {head}
      <label htmlFor={name} className="sr-only">Answer to question {n}</label>
      {q.kind === "numeric"
        ? <Input name={name} type="number" step="any" inputMode="decimal" className="max-w-xs" />
        : <Textarea name={name} rows={6} maxLength={8000} />}
      {q.kind === "numeric" && q.tolerance > 0 && <p className="mt-1 text-sm text-muted">Accepted within ±{fmtNum(q.tolerance * 100)}%.</p>}
    </fieldset>
  );
}

function Review({ q, n, given, correct }: { q: Q; n: number; given: Answer; correct: unknown }) {
  const show = (v: unknown) => {
    if (v === null || v === undefined || v === "") return "—";
    if (q.kind === "single") return q.options[Number(v)] ?? "—";
    if (q.kind === "multi") return (v as number[]).map((i) => q.options[i]).join(", ") || "—";
    return String(v);
  };
  if (q.kind === "text") return <li><span className="label mr-2">Q{n}</span>Scored by an admin.</li>;
  const ok = isCorrect({ ...q, correct } as ScoredQuestion, given);
  return (
    <li>
      <span className="label mr-2">Q{n}</span>
      <span className={ok ? "text-bone" : "text-muted"}>{ok ? "Correct" : "Incorrect"}</span>
      {" · you: "}{show(given)}{!ok && <> · answer: {show(correct)}</>}
    </li>
  );
}
