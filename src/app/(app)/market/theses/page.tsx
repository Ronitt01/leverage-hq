import Link from "next/link";
import { requireMe } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/server";
import { ActionForm } from "@/components/form";
import { Avatar, Empty, Field, Input, SectionTitle, Select, Textarea, cx } from "@/components/ui";
import { getInstruments } from "@/lib/market/data";
import { settle } from "@/lib/market/engine";
import { analysts, theses } from "@/lib/market/theses";
import { price as fmtPrice } from "@/lib/market/format";
import { cosignAction, postThesisAction } from "../club-actions";

export const metadata = { title: "Theses · Market" };

type T = Awaited<ReturnType<typeof theses>>[number];
const STAMP = { target: "Target hit", stop: "Stopped out", expired: "Ran out of time" } as const;
const r = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(1)}R`;

export default async function Theses() {
  const me = await requireMe();
  const { book, ctx } = await settle(me.id);
  const { now } = ctx;
  const [list, records, insts, people] = await Promise.all([
    theses(now, { limit: 60 }), analysts(), getInstruments(),
    createAdminClient().from("profiles").select("id, display_name"),
  ]);
  const name = new Map((people.data ?? []).map((p) => [p.id, p.display_name]));
  const code = new Map(insts.map((i) => [i.id, i.code]));
  // a thesis only goes on a live position: delivery, or intraday while the market is open
  const live = new Map<number, number>();
  for (const p of book.positions.values()) if (p.product === "CNC" || (p.product === "MIS" && now.status === "open")) live.set(p.instrument_id, (live.get(p.instrument_id) ?? 0) + p.qty);
  const mine = [...live].filter(([, q]) => q !== 0);
  const open = list.filter((t) => t.status === "open"), settled = list.filter((t) => t.status !== "open");

  return (
    <div className="flex flex-col gap-12">
      <header className="max-w-2xl">
        <h1 className="text-3xl md:text-[2.5rem]">Theses</h1>
        <p className="mt-3 text-muted">Calls with receipts. A thesis goes up only on a trade you’re already in: your entry is the position’s price, and you set the stop, the target and the timeframe. The replay scores it, and the record shows how good your analysis is, apart from how much money you made.</p>
      </header>

      <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-12">
          <section aria-labelledby="open-h">
            <SectionTitle id="open-h">Playing out</SectionTitle>
            {open.length ? (
              <ul className="@container divide-y divide-line border-y border-line">{open.map((t) => <Row key={t.id} t={t} me={me.id} name={name} code={code} />)}</ul>
            ) : (
              <Empty title="No theses playing out" plate={null}>Hold a position and post the first one.</Empty>
            )}
          </section>
          {settled.length > 0 && (
            <section aria-labelledby="settled-h">
              <SectionTitle id="settled-h">Settled</SectionTitle>
              <ul className="@container divide-y divide-line border-y border-line">{settled.map((t) => <Row key={t.id} t={t} me={me.id} name={name} code={code} />)}</ul>
            </section>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-12 self-start">
          <section aria-labelledby="post-h" className="border border-line p-4 md:p-5">
            <h2 id="post-h" className="font-display text-lg">Post a thesis</h2>
            {mine.length ? (
              <>
                <p className="mt-1 mb-4 text-sm text-muted">On one of your live positions. Long or short comes from the position.</p>
                <ActionForm action={postThesisAction} submit="Post it">
                  <Field label="Position" name="instrument_id">
                    <Select id="instrument_id" name="instrument_id" required defaultValue="">
                      <option value="" disabled>Pick a position</option>
                      {mine.map(([id, q]) => <option key={id} value={id}>{code.get(id)} · {q > 0 ? "long" : "short"} {Math.abs(q)}</option>)}
                    </Select>
                  </Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Stop-loss (₹)" name="stop"><Input name="stop" inputMode="decimal" required autoComplete="off" /></Field>
                    <Field label="Target (₹)" name="target"><Input name="target" inputMode="decimal" required autoComplete="off" /></Field>
                  </div>
                  <Field label="Timeframe" name="days">
                    <Select id="days" name="days" required defaultValue="5">{[1, 3, 5, 10, 20].map((n) => <option key={n} value={n}>{n} trading day{n > 1 ? "s" : ""}</option>)}</Select>
                  </Field>
                  <Field label="Why" name="reason" hint="What you see, and what would prove you wrong. 10 to 600 characters.">
                    <Textarea id="reason" name="reason" rows={4} minLength={10} maxLength={600} required aria-describedby="reason-hint" />
                  </Field>
                </ActionForm>
              </>
            ) : (
              <p className="mt-1 text-sm text-muted">You need a live position first. <Link href="/market" className="underline underline-offset-4 hover:text-bone">Find a trade</Link>, then come back to say why you took it.</p>
            )}
          </section>

          <section aria-labelledby="records-h">
            <SectionTitle id="records-h">Analyst records</SectionTitle>
            {records.length ? (
              <ol className="divide-y divide-line border-y border-line">
                {records.slice(0, 15).map((x, i) => (
                  <li key={x.user_id} className={cx("grid grid-cols-[1.5rem_1fr_auto] items-center gap-3 py-2.5", x.user_id === me.id && "bg-raise")}>
                    <span className={cx("num text-right", i < 3 ? "text-orange" : "text-muted")}>{i + 1}</span>
                    <span className="min-w-0">
                      <span className="block truncate">{name.get(x.user_id) ?? "Former member"}</span>
                      <span className="text-sm text-muted">{x.right} of {x.settled} right · {x.targets} target{x.targets === 1 ? "" : "s"}</span>
                    </span>
                    <span className={cx("num", x.avgR >= 0 ? "text-bone" : "text-red")}>{r(x.avgR)}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <Empty title="No records yet" plate={null}>Records start once theses settle.</Empty>
            )}
            <p className="mt-3 text-sm text-muted">R is the result in units of the risk taken: −1R at the stop, +2R for a target twice as far as the stop.</p>
          </section>
        </div>
      </div>
    </div>
  );
}

function Row({ t, me, name, code }: { t: T; me: string; name: Map<string, string>; code: Map<number, string> }) {
  const who = name.get(t.user_id) ?? "Former member";
  const c = code.get(t.instrument_id) ?? "";
  const signed = t.cosigners.includes(me);
  return (
    <li className="grid gap-x-8 gap-y-3 py-5 @2xl:grid-cols-[minmax(0,1fr)_11rem]">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Avatar name={who} />
          <span className="font-semibold">{who}</span>
          <span className="label">{t.side} <Link href={`/market/${c}`} className="hover:text-bone">{c}</Link> · Day {t.day} to {t.ends}</span>
        </p>
        <blockquote className={cx("m-0 mt-2 whitespace-pre-wrap break-words", t.status === "open" ? "text-bone" : "text-muted")}>{t.reason}</blockquote>
        <p className="num mt-2 flex flex-wrap gap-x-4 text-sm text-muted">
          <span>Entry ₹{fmtPrice(t.entry)}</span><span>Stop ₹{fmtPrice(t.stop)}</span><span>Target ₹{fmtPrice(t.target)}</span>
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 @2xl:flex-col @2xl:items-end">
        {t.status === "open" ? (
          <>
            <span className="label text-gold">Playing out</span>
            {t.r != null && <span className={cx("num text-sm", t.r >= 0 ? "text-bone" : "text-red")}>{r(t.r)} so far</span>}
          </>
        ) : (
          <>
            <span className={cx("inline-block -rotate-3 border-2 px-2.5 py-0.5 font-display text-sm font-bold uppercase tracking-[0.12em]", (t.r ?? 0) > 0 ? "border-gold text-gold" : "border-red text-red")}>{STAMP[t.status]}</span>
            {t.r != null && <span className="num text-sm">{r(t.r)}</span>}
          </>
        )}
        <span className="text-sm text-muted">{t.cosigners.length ? `${t.cosigners.length} co-signed` : "No co-signs yet"}{signed ? ", you too" : ""}</span>
        {t.status === "open" && t.user_id !== me && !signed && (
          <ActionForm action={cosignAction} submit="Co-sign" variant="secondary" small quiet reset={false} className="contents">
            <input type="hidden" name="id" value={t.id} />
          </ActionForm>
        )}
      </div>
    </li>
  );
}
