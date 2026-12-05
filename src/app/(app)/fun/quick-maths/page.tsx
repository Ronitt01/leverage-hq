import { requireMe } from "@/lib/auth";
import { MATHS_SECONDS, getPlay, getPuzzle } from "@/lib/fun/games";
import { istDate, mathsCorrect } from "@/lib/fun/pure";
import { ButtonLink, Notice, Tag } from "@/components/ui";
import { GameHeader, NotReady } from "../parts";
import { MathsForm, MathsStart } from "./game";

export const metadata = { title: "Quick Maths · Fun Floor" };

const show = (n: number, unit: string) =>
  unit === "₹" ? `₹${Math.round(n).toLocaleString("en-IN")}` : `${Number(n.toFixed(2)).toLocaleString("en-IN")}${unit === "%" ? "%" : unit === "×" ? "×" : ` ${unit}`}`;

export default async function QuickMaths() {
  const me = await requireMe();
  const day = istDate();
  const [p, play] = await Promise.all([getPuzzle("maths", day), getPlay(me.id, day, "maths")]);

  return (
    <div className="flex flex-col gap-8">
      <GameHeader game="maths">
        <p className="text-sm text-muted">Answers within 1% count. Type plain numbers; ₹, % and commas are fine.</p>
      </GameHeader>
      {!p ? <NotReady /> : !play ? (
        <MathsStart seconds={MATHS_SECONDS} />
      ) : !play.finished_at ? (
        // questions reach the browser only after the clock has started on the server
        <MathsForm questions={p.questions.map((q) => ({ prompt: q.prompt, unit: q.unit }))} endsAt={Date.parse(play.started_at) + MATHS_SECONDS * 1000} />
      ) : (
        <div className="flex flex-col gap-6">
          <div className="flex flex-wrap items-end justify-between gap-4 border border-line p-5">
            <p>
              <span className="label block">Today’s score</span>
              <span className="num text-4xl font-bold text-orange">{play.score}</span><span className="num text-xl text-muted"> / {p.questions.length}</span>
            </p>
            <ButtonLink href="/fun" variant="secondary">Back to Fun Floor</ButtonLink>
          </div>
          {!!play.state.late && <Notice tone="error">Your answers arrived after the clock ran out, so they didn’t score.</Notice>}
          <ol className="divide-y divide-line border-y border-line">
            {p.questions.map((q, i) => {
              const given = ((play.state.answers as string[] | undefined) ?? [])[i] ?? "";
              const ok = !play.state.late && mathsCorrect(q, given);
              return (
                <li key={i} className="flex flex-col gap-2 py-4 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                  <p className="max-w-2xl"><span className="label mr-2">Q{i + 1}</span>{q.prompt}</p>
                  <p className="flex shrink-0 items-center gap-3 text-sm">
                    <span className="text-muted">You: <span className="num text-bone">{given || "—"}</span></span>
                    <span className="text-muted">Answer: <span className="num text-bone">{show(q.answer, q.unit)}</span></span>
                    <Tag tone={ok ? "orange" : "red"}>{ok ? "Right" : "Wrong"}</Tag>
                  </p>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </div>
  );
}
