import Link from "next/link";
import { notFound } from "next/navigation";
import { requireMe, isAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/server";
import { Empty, Field, Input, PageHeader, Panel, SectionTitle, Select, Tag, Textarea } from "@/components/ui";
import { ActionForm } from "@/components/form";
import { LocalTime } from "@/components/local-time";
import { ChallengeFields } from "@/components/league-challenge-fields";
import { CHALLENGE_LABEL, fmtNum } from "@/lib/format";
import { addQuestion, adjustScore, deleteChallenge, deleteQuestion, scoreSubmission, updateChallenge } from "../../actions";
import { isCorrect, type Answer, type ScoredQuestion } from "../../scoring";

type Q = { id: string; position: number; prompt: string; kind: "single" | "multi" | "numeric" | "text"; options: string[]; correct: unknown; tolerance: number; points: number };

export default async function ManageChallengePage({ params }: PageProps<"/league/[id]/manage">) {
  const { id } = await params;
  const me = await requireMe();
  if (!isAdmin(me)) notFound();
  const db = createAdminClient(); // admin-only page (checked above)
  const [{ data: c }, { data: qs }, { data: subs }] = await Promise.all([
    db.from("challenges").select("*").eq("id", id).maybeSingle(),
    db.from("questions").select("id, position, prompt, kind, options, correct, tolerance, points").eq("challenge_id", id).order("position"),
    db.from("submissions")
      .select("id, attempt, status, answers, response, auto_score, final_score, feedback, submitted_at, user:profiles!user_id(display_name), score_adjustments(delta, reason, created_at)")
      .eq("challenge_id", id).order("status").order("submitted_at", { ascending: false }),
  ]);
  if (!c) notFound();
  const questions = (qs ?? []) as Q[];
  const all = subs ?? [];
  const pending = all.filter((s) => s.status === "submitted");

  return (
    <div className="flex flex-col gap-12">
      <div>
        <Link href={`/league/${c.id}`} className="label hover:text-bone">← Member view</Link>
        <div className="mt-4">
          <PageHeader eyebrow={`Manage · ${CHALLENGE_LABEL[c.type as keyof typeof CHALLENGE_LABEL]}`} title={c.title}>
            <Link href="/league/manage" className="label hover:text-bone">All challenges</Link>
          </PageHeader>
        </div>
      </div>

      <section aria-labelledby="subs">
        <SectionTitle id="subs" action={pending.length ? <Tag tone="orange">{pending.length} to score</Tag> : undefined}>Submissions</SectionTitle>
        {all.length ? (
          <ul className="flex flex-col gap-4">
            {all.map((s) => {
              const adj = (s.score_adjustments ?? []) as { delta: number; reason: string }[];
              const total = s.final_score === null ? null : Number(s.final_score) + adj.reduce((a, x) => a + Number(x.delta), 0);
              const name = (s.user as unknown as { display_name: string } | null)?.display_name ?? "Member";
              const answers = (s.answers ?? {}) as Record<string, Answer>;
              return (
                <Panel key={s.id} as="li">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <p className="font-display text-lg font-semibold">{name}</p>
                      <p className="text-sm text-muted">Attempt {s.attempt} · <LocalTime iso={s.submitted_at} /></p>
                    </div>
                    <div className="text-right">
                      {total === null ? <Tag tone="orange">Awaiting score</Tag> : <p><span className="num text-3xl font-bold text-orange">{fmtNum(total)}</span><span className="num text-muted"> / {c.max_points}</span></p>}
                      {s.auto_score !== null && <p className="num text-sm text-muted">Auto {fmtNum(Number(s.auto_score))}</p>}
                    </div>
                  </div>

                  {questions.length > 0 && Object.keys(answers).length > 0 && (
                    <ol className="mt-4 flex flex-col gap-2 border-t border-line pt-3 text-sm">
                      {questions.map((q, i) => {
                        const a = answers[q.id] ?? null;
                        const ok = isCorrect(q as ScoredQuestion, a);
                        return (
                          <li key={q.id}>
                            <span className="label mr-2">Q{i + 1}</span>
                            {ok === null ? <span className="whitespace-pre-line">{show(q, a)}</span> : <><span className={ok ? "text-bone" : "text-muted"}>{ok ? "Correct" : "Incorrect"}</span> · {show(q, a)}</>}
                          </li>
                        );
                      })}
                    </ol>
                  )}
                  {s.response && <p className="mt-4 whitespace-pre-line border-t border-line pt-3">{s.response}</p>}
                  {s.feedback && <p className="mt-3 border-l-2 border-orange pl-3 text-sm">{s.feedback}</p>}
                  {adj.map((a, i) => <p key={i} className="mt-2 text-sm text-muted">Adjusted {a.delta > 0 ? "+" : ""}{a.delta}: {a.reason}</p>)}

                  <div className="mt-4 border-t border-line pt-4">
                    {s.status === "submitted" ? (
                      <ActionForm action={scoreSubmission.bind(null, s.id)} submit="Save score and notify" small>
                        <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
                          <Field label="Final score" name={`final_score-${s.id}`} hint={`0 to ${c.max_points}`}>
                            <Input id={`final_score-${s.id}`} name="final_score" type="number" step="any" min={0} max={c.max_points} required defaultValue={s.auto_score ?? undefined} />
                          </Field>
                          <Field label="Feedback" name={`feedback-${s.id}`}>
                            <Textarea id={`feedback-${s.id}`} name="feedback" rows={3} maxLength={4000} />
                          </Field>
                        </div>
                        <p className="text-sm text-muted">Scores are final once saved. Later corrections need an adjustment with a reason.</p>
                      </ActionForm>
                    ) : (
                      <details>
                        <summary className="label cursor-pointer hover:text-bone">Correct this score</summary>
                        <ActionForm action={adjustScore.bind(null, s.id)} submit="Add adjustment" small variant="secondary" className="mt-3 flex flex-col gap-4">
                          <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
                            <Field label="Points (+/−)" name={`delta-${s.id}`}>
                              <Input id={`delta-${s.id}`} name="delta" type="number" step="any" required />
                            </Field>
                            <Field label="Reason" name={`reason-${s.id}`} hint="Shown to the member and kept in the audit log.">
                              <Input id={`reason-${s.id}`} name="reason" required minLength={3} maxLength={500} />
                            </Field>
                          </div>
                        </ActionForm>
                      </details>
                    )}
                  </div>
                </Panel>
              );
            })}
          </ul>
        ) : <Empty title="No submissions yet">They appear here as members submit.</Empty>}
      </section>

      <div className="grid gap-10 lg:grid-cols-2">
        <section aria-labelledby="questions">
          <SectionTitle id="questions">Questions</SectionTitle>
          {questions.length ? (
            <ol className="divide-y divide-line border-y border-line">
              {questions.map((q, i) => (
                <li key={q.id} className="flex items-start justify-between gap-4 py-3">
                  <div className="text-sm">
                    <p className="text-base"><span className="label mr-2">Q{i + 1}</span>{q.prompt}</p>
                    <p className="text-muted">{q.kind} · <span className="num">{q.points}</span> pts{q.kind !== "text" && <> · answer: {show(q, q.correct as Answer)}</>}{q.kind === "numeric" && q.tolerance > 0 && <> ±{fmtNum(q.tolerance * 100)}%</>}</p>
                  </div>
                  <ActionForm action={deleteQuestion.bind(null, c.id, q.id)} submit="Delete" variant="ghost" small confirm="Delete this question? Past answers to it stay stored but no longer show." className="flex" quiet />
                </li>
              ))}
            </ol>
          ) : <Empty title="No questions">Members will write a free-text response instead.</Empty>}

          <h3 className="label mb-3 mt-8">Add a question</h3>
          <Panel as="div">
            <ActionForm action={addQuestion.bind(null, c.id)} submit="Add question">
              <div className="grid grid-cols-2 gap-4">
                <Field label="Kind" name="kind">
                  <Select name="kind" required>
                    <option value="single">Single choice</option>
                    <option value="multi">Multiple choice</option>
                    <option value="numeric">Number</option>
                    <option value="text">Written (scored by admin)</option>
                  </Select>
                </Field>
                <Field label="Points" name="points"><Input name="points" type="number" min={1} max={1000} required defaultValue={10} /></Field>
              </div>
              <Field label="Question" name="prompt"><Textarea name="prompt" rows={2} required maxLength={2000} /></Field>
              <Field label="Options" name="options" hint="Choice questions: one option per line, at least two."><Textarea name="options" rows={4} /></Field>
              <div className="grid grid-cols-2 gap-4">
                <Field label="Correct answer" name="correct" hint="Option numbers (e.g. 2 or 1, 3), or the number."><Input name="correct" /></Field>
                <Field label="Tolerance %" name="tolerance" hint="Number questions only."><Input name="tolerance" type="number" min={0} max={100} step="any" defaultValue={0} /></Field>
              </div>
            </ActionForm>
          </Panel>
        </section>

        <section aria-labelledby="edit">
          <SectionTitle id="edit">Details</SectionTitle>
          <Panel as="div">
            <ActionForm action={updateChallenge.bind(null, c.id)} submit="Save changes" reset={false}>
              <ChallengeFields d={c} />
            </ActionForm>
          </Panel>
          <div className="mt-8 border-l-2 border-red pl-4">
            <h3 className="label mb-2">Delete challenge</h3>
            <p className="mb-3 text-sm text-muted">Removes the challenge, its questions and every submission and score. Points leave the leaderboard.</p>
            <ActionForm action={deleteChallenge.bind(null, c.id)} submit="Delete challenge" variant="danger" small confirm={`Delete “${c.title}” and all its submissions? This cannot be undone.`} />
          </div>
        </section>
      </div>
    </div>
  );
}

function show(q: Pick<Q, "kind" | "options">, v: Answer | unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (q.kind === "single") return q.options[Number(v)] ?? "—";
  if (q.kind === "multi") return Array.isArray(v) ? v.map((i) => q.options[i]).join(", ") || "—" : "—";
  return String(v);
}
