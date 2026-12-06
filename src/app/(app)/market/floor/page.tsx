import Link from "next/link";
import { requireMe } from "@/lib/auth";
import { Empty, SectionTitle, cx } from "@/components/ui";
import { getInstruments, getNow } from "@/lib/market/data";
import { MIN_CROWD } from "@/lib/market/club";
import { crowdNow, floorHistory, reportText } from "@/lib/market/floor";
import { pct } from "@/lib/market/format";
import { CrowdBar } from "../club-ui";

export const metadata = { title: "The floor · Market" };

export default async function Floor() {
  await requireMe();
  const { now } = await getNow();
  const [crowd, { reports, after }, insts] = await Promise.all([crowdNow(now), floorHistory(now.completed), getInstruments()]);
  const inst = new Map(insts.map((i) => [i.id, i]));
  const code = (id: number) => inst.get(id)?.code ?? `#${id}`;
  const crowded = [...crowd].filter(([, c]) => c.members >= MIN_CROWD).sort((a, b) => b[1].members - a[1].members).slice(0, 10);
  const [latest, ...older] = reports;
  const lines = (r: (typeof reports)[number]) => reportText(r, code).split("\n").slice(2, -2);
  const ups = after.filter((a) => a.move > 0).length;
  const avg = after.length ? after.reduce((s, a) => s + a.move, 0) / after.length : 0;

  return (
    <div className="flex flex-col gap-12">
      <header className="max-w-2xl">
        <h1 className="text-3xl md:text-[2.5rem]">The floor</h1>
        <p className="mt-3 text-muted">Where the club is positioned, and what happened on the floor each day. Everything here is a total across at least {MIN_CROWD} members, so nobody’s own trades show.</p>
      </header>

      <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <section aria-labelledby="report-h" className="min-w-0">
          <SectionTitle id="report-h">{latest ? `Floor report, Day ${latest.day}` : "Floor report"}</SectionTitle>
          {latest ? (
            <>
              <ul className="divide-y divide-line border-y border-line">
                {lines(latest).map((l) => <li key={l} className="py-3">{l}</li>)}
              </ul>
              <p className="mt-3 text-sm text-muted">Posted in #trades after every replay day.</p>
            </>
          ) : (
            <Empty title="No report yet" plate={null}>The first floor report goes up after the next replay day ends.</Empty>
          )}
        </section>

        <section aria-labelledby="crowd-h" className="min-w-0">
          <SectionTitle id="crowd-h">Most crowded</SectionTitle>
          {crowded.length ? (
            <ol className="divide-y divide-line border-y border-line">
              {crowded.map(([id, c], i) => (
                <li key={id} className="grid grid-cols-[1.5rem_1fr] gap-x-3 py-3">
                  <span className={cx("num pt-0.5 text-right", i < 3 ? "text-orange" : "text-muted")}>{i + 1}</span>
                  <div className="min-w-0">
                    <p className="flex items-baseline justify-between gap-3">
                      <Link href={`/market/${code(id)}`} className="font-display font-semibold hover:text-orange">{code(id)}</Link>
                      <span className="text-sm text-muted">{c.members} members</span>
                    </p>
                    <CrowdBar c={c} className="mt-2" />
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <Empty title="Not crowded anywhere" plate={null}>A stock shows here once {MIN_CROWD} or more members hold it.</Empty>
          )}
          <p className="mt-3 text-sm text-muted">{now.status === "open" ? "Live: delivery and intraday positions." : "Delivery positions. Intraday counts while the market is open."}</p>
        </section>
      </div>

      <section aria-labelledby="pile-h">
        <SectionTitle id="pile-h">When the club piles in</SectionTitle>
        {after.length ? (
          <div className="grid gap-8 md:grid-cols-[18rem_minmax(0,1fr)]">
            <div>
              <p className="num text-4xl font-semibold">{ups}<span className="text-xl text-muted"> of {after.length}</span></p>
              <p className="mt-2 text-muted">times the stock the club held most into the close went up the next day. Average next-day move <span className={cx("num", avg >= 0 ? "text-bone" : "text-red")}>{pct(avg)}</span>.</p>
            </div>
            <ul className="divide-y divide-line border-y border-line">
              {after.slice(0, 8).map((a) => (
                <li key={a.day} className="grid grid-cols-[5rem_1fr_auto] items-baseline gap-3 py-2.5">
                  <span className="label">Day {a.day}</span>
                  <span><Link href={`/market/${code(a.id)}`} className="font-semibold hover:text-orange">{code(a.id)}</Link> <span className="text-sm text-muted">held by {a.members}</span></span>
                  <span className={cx("num", a.move >= 0 ? "text-bone" : "text-red")}>{pct(a.move)}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <Empty title="Not enough history yet" plate={null}>After a few floor reports this shows how the club’s favourite stock did the day after.</Empty>
        )}
      </section>

      {older.length > 0 && (
        <section aria-labelledby="past-h">
          <SectionTitle id="past-h">Earlier reports</SectionTitle>
          <ul className="divide-y divide-line border-y border-line">
            {older.map((r) => (
              <li key={r.day}>
                <details className="group py-3">
                  <summary className="flex min-h-9 cursor-pointer items-center justify-between gap-3 font-display font-semibold">
                    Day {r.day}
                    <span aria-hidden className="label transition-transform duration-150 group-open:rotate-90">›</span>
                  </summary>
                  <ul className="mt-2 flex flex-col gap-1.5 text-muted">{lines(r).map((l) => <li key={l}>{l}</li>)}</ul>
                </details>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
