import Link from "next/link";
import { Empty } from "@/components/ui";

/** Stands in for Takeovers, Deal room and Tycoon while they are switched off (GAMES_OPEN). */
export function ComingSoon({ name }: { name: string }) {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl md:text-3xl">{name}</h1>
      <Empty title="Coming soon" action={<Link href="/market" className="font-display text-sm font-semibold uppercase tracking-[0.08em] text-muted hover:text-bone">Back to stocks</Link>}>
        {name} is being set up and opens to members later. Nothing here touches your trading account.
      </Empty>
    </div>
  );
}
