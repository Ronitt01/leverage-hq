import { requireMe } from "@/lib/auth";
import { HILO_PAIRS, getPlay, getPuzzle } from "@/lib/fun/games";
import { istDate } from "@/lib/fun/pure";
import { GameHeader, NotReady } from "../parts";
import { HigherLowerGame } from "./game";

export const metadata = { title: "Higher or Lower · Fun Floor" };

export default async function HigherLower() {
  const me = await requireMe();
  const day = istDate();
  const [p, play] = await Promise.all([getPuzzle("hilo", day), getPlay(me.id, day, "hilo")]);
  const step = (play?.state.step as number | undefined) ?? 0;
  const view = (s: { code: string; name: string; sector: string }) => ({ code: s.code, name: s.name, sector: s.sector });

  return (
    <div className="flex flex-col gap-8">
      <GameHeader game="hilo">
        {p && <p className="text-sm text-muted">Figures are from the replay, {p.asOf ? `as of the close of Day ${p.asOf}` : `at the open of Day ${p.live}`}. Up to {HILO_PAIRS} rounds.</p>}
      </GameHeader>
      {!p ? <NotReady /> : (
        <HigherLowerGame
          span={p.span ?? 252}
          step={step}
          finished={play?.finished_at ? play.score : null}
          // only the current pair goes to the browser, never the figures behind it
          pair={play?.finished_at ? null : { metric: p.pairs[step].metric, a: view(p.pairs[step].a), b: view(p.pairs[step].b) }}
        />
      )}
    </div>
  );
}
