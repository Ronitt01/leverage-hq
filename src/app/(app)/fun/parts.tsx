import Link from "next/link";
import type { ReactNode } from "react";
import { Empty } from "@/components/ui";
import { NextGames } from "./countdown";

export const GAME_META = {
  chart: { href: "/fun/chart-call", title: "Chart Call", blurb: "Five unnamed charts. Will each one be higher or lower 5 trading days later?", max: 5 },
  hilo: { href: "/fun/higher-lower", title: "Higher or Lower", blurb: "Two companies, one question. Keep picking right; one miss ends the run.", max: 20 },
  maths: { href: "/fun/quick-maths", title: "Quick Maths", blurb: "Five finance calculations against a 60-second clock.", max: 5 },
} as const;

export function GameHeader({ game, children }: { game: keyof typeof GAME_META; children?: ReactNode }) {
  const m = GAME_META[game];
  return (
    <header className="flex flex-col gap-2">
      <p className="flex flex-wrap items-center justify-between gap-2">
        <Link href="/fun" className="label hover:text-bone">← Fun Floor</Link>
        <span className="label">Next game in <span className="text-bone"><NextGames /></span></span>
      </p>
      <h1 className="text-3xl md:text-[2.5rem]">{m.title}</h1>
      <p className="max-w-2xl text-muted">{m.blurb} A new one every day at midnight IST, the same for everyone.</p>
      {children}
    </header>
  );
}

export const NotReady = () => (
  <Empty title="Opens when the market replay starts">This game is built from the market replay, which an admin hasn’t started yet. Quick Maths is open every day.</Empty>
);
