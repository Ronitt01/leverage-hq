import type { Metadata } from "next";
import { requireMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fmtMoney } from "@/lib/format";
import { ButtonLink, Empty, PageHeader, Panel, Tag } from "@/components/ui";
import { LocalTime } from "@/components/local-time";

export const metadata: Metadata = { title: "Trade journal" };

const ACCURACY = { right: "Thesis right", partly: "Partly right", wrong: "Thesis wrong" } as const;

/** Private journal: every thesis this member wrote, the club orders linked to it, and the reflection after closing. */
export default async function JournalPage() {
  const me = await requireMe();
  const db = await createClient();
  const [{ data: theses }, { data: orders }, { data: reflections }] = await Promise.all([
    db.from("trade_theses").select("id, symbol, thesis, catalyst, horizon, risk, invalidation, created_at, locked_at").eq("user_id", me.id).order("created_at", { ascending: false }),
    db.from("club_orders").select("id, thesis_id, side, type, qty, filled_qty, filled_avg_price, status, created_at").eq("user_id", me.id).order("created_at"),
    db.from("reflections").select("id, thesis_id, outcome, thesis_accuracy, lesson, followed_plan, created_at").eq("user_id", me.id),
  ]);

  return (
    <div>
      <PageHeader eyebrow="Trading Lab · private to you" title="Trade journal">
        <ButtonLink href="/trading" variant="secondary" small>Back to Trading Lab</ButtonLink>
      </PageHeader>

      {theses?.length ? (
        <ol className="flex flex-col gap-6">
          {theses.map((t) => {
            const linked = (orders ?? []).filter((o) => o.thesis_id === t.id);
            const r = (reflections ?? []).find((x) => x.thesis_id === t.id);
            return (
              <Panel key={t.id} as="li">
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <h2 className="font-display text-2xl font-semibold">{t.symbol}</h2>
                  <p className="flex flex-wrap items-center gap-2">
                    {t.locked_at ? <Tag>Locked</Tag> : <Tag tone="orange">Not sent</Tag>}
                    <LocalTime iso={t.created_at} format="date" className="label" />
                  </p>
                </div>
                <p className="mt-3 whitespace-pre-line break-words">{t.thesis}</p>
                <dl className="mt-4 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
                  {([["Catalyst", t.catalyst], ["Holding period", t.horizon], ["Key risk", t.risk], ["Invalidation", t.invalidation]] as const).map(([k, v]) => (
                    <div key={k}><dt className="label">{k}</dt><dd className="mt-0.5 break-words">{v}</dd></div>
                  ))}
                </dl>

                {linked.length > 0 && (
                  <ul className="mt-5 flex flex-col gap-1.5 border-t border-line pt-4 text-sm">
                    {linked.map((o) => (
                      <li key={o.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <LocalTime iso={o.created_at} format="date" className="label" />
                        <span className="capitalize">{o.side} {o.qty} · {o.type}</span>
                        {Number(o.filled_qty ?? 0) > 0 && <span className="num text-muted">filled {o.filled_qty} @ {fmtMoney(Number(o.filled_avg_price))}</span>}
                        <Tag tone={o.status === "filled" ? "gold" : "default"}>{o.status.replace(/_/g, " ")}</Tag>
                      </li>
                    ))}
                  </ul>
                )}

                {r && (
                  <div className="mt-5 border-l-2 border-gold pl-4">
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="label text-bone">Reflection</span>
                      <Tag tone={r.thesis_accuracy === "wrong" ? "red" : "gold"}>{ACCURACY[r.thesis_accuracy as keyof typeof ACCURACY]}</Tag>
                      <Tag>{r.followed_plan ? "Followed plan" : "Broke plan"}</Tag>
                    </p>
                    <p className="mt-2 break-words text-sm">{r.outcome}</p>
                    <p className="mt-2 break-words text-sm"><span className="label mr-2">Lesson</span>{r.lesson}</p>
                  </div>
                )}
              </Panel>
            );
          })}
        </ol>
      ) : (
        <Empty title="Your journal is empty" action={<ButtonLink href="/trading" variant="secondary">Open Trading Lab</ButtonLink>}>
          Every buy starts with a written thesis. Your theses, the orders linked to them and your reflections after closing a trade collect here, visible only to you.
        </Empty>
      )}
    </div>
  );
}
