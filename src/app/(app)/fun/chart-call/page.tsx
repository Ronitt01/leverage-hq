import { requireMe } from "@/lib/auth";
import { getPlay, getPuzzle } from "@/lib/fun/games";
import { istDate } from "@/lib/fun/pure";
import { GameHeader, NotReady } from "../parts";
import { ChartCallGame } from "./game";

export const metadata = { title: "Chart Call · Fun Floor" };

export default async function ChartCall() {
  const me = await requireMe();
  const day = istDate();
  const [p, play] = await Promise.all([getPuzzle("chart", day), getPlay(me.id, day, "chart")]);
  const done = play?.finished_at ? play : null;

  return (
    <div className="flex flex-col gap-8">
      <GameHeader game="chart">
        <p className="text-sm text-muted">Each chart shows 60 trading days of a stock from the replay’s past, rebased to 100 so you can’t tell which one it is.</p>
      </GameHeader>
      {!p ? <NotReady game="chart" /> : (
        <ChartCallGame
          // the answers only leave the server once today's calls are locked in
          items={p.items.map((it) => ({ bars: it.bars, ...(done && { after: it.after, up: it.up, move: it.move }) }))}
          result={done ? { picks: done.state.picks as ("up" | "down")[], score: done.score } : null}
        />
      )}
    </div>
  );
}
