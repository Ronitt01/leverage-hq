import Link from "next/link";
import { can, requireMe } from "@/lib/auth";
import { ActionForm } from "@/components/form";
import { Empty, Field, Select, SectionTitle, Textarea, cx } from "@/components/ui";
import { getInstruments, getNow } from "@/lib/market/data";
import { pct } from "@/lib/market/format";
import { SPANS, TIPSTERS } from "@/lib/market/whisper";
import { whisper, type WhisperTip } from "@/lib/market/whisper-data";
import { deleteTip, postTip } from "./actions";

export const metadata = { title: "Insider tips · Market" };

const WHO = Object.fromEntries(TIPSTERS.map((t) => [t.key, t]));

export default async function Tips() {
  const me = await requireMe();
  const staff = can(me, ["trading_moderator"]);
  const { now } = await getNow();
  const [{ tips, record }, instruments] = await Promise.all([whisper(me.id, now), staff ? getInstruments() : Promise.resolve([])]);
  const live = tips.filter((t) => t.right == null);
  const past = tips.filter((t) => t.right != null);

  return (
    <div className="flex flex-col gap-12">
      <header className="max-w-2xl">
        <h1 className="text-3xl md:text-[2.5rem]">Insider tips</h1>
        <p className="mt-3 text-muted">People who swear they know what happens next. Some of them do. Every tip is stamped right or wrong in public once it plays out, so you can work out who to trust.</p>
      </header>

      <section aria-label="The tipsters" className="grid border-y border-line sm:grid-cols-3">
        {TIPSTERS.map((t, i) => {
          const r = record[t.key];
          return (
            <div key={t.key} className={cx("py-4", i > 0 && "border-line max-sm:border-t sm:border-l sm:pl-6", i < 2 && "sm:pr-6")}>
              <p className="font-display text-lg font-semibold">{t.name}</p>
              <p className="text-sm text-muted">{t.who}</p>
              <p className="num mt-2 text-xl font-semibold">{r.total ? <>{r.right}<span className="text-base text-muted"> of {r.total} right</span></> : <span className="text-base text-muted">No record yet</span>}</p>
            </div>
          );
        })}
      </section>

      <div className={cx("grid gap-12", staff && "lg:grid-cols-[minmax(0,1fr)_22rem]")}>
        <div className="flex min-w-0 flex-col gap-12">
          <section aria-labelledby="live-h">
            <SectionTitle id="live-h">Playing out</SectionTitle>
            {live.length ? (
              <ul className="@container divide-y divide-line border-y border-line">{live.map((t) => <Row key={t.id} t={t} staff={staff} />)}</ul>
            ) : (
              <Empty title="No tips out right now" plate={null}>They drop whenever the insiders feel like talking. You’ll get a notification.</Empty>
            )}
          </section>
          {past.length > 0 && (
            <section aria-labelledby="past-h">
              <SectionTitle id="past-h">How they played out</SectionTitle>
              <ul className="@container divide-y divide-line border-y border-line">{past.map((t) => <Row key={t.id} t={t} staff={staff} />)}</ul>
            </section>
          )}
        </div>

        {staff && (
          <section aria-labelledby="post-h" className="self-start border border-line p-4 md:p-5">
            <h2 id="post-h" className="font-display text-lg">Drop a tip</h2>
            <p className="mt-1 mb-4 text-sm text-muted">Only admins and trading moderators see this. A true or fake tip reads the replay’s future to point the right or wrong way.</p>
            <ActionForm action={postTip} submit="Send the tip">
              <Field label="Tipster" name="tipster">
                <Select id="tipster" name="tipster" required defaultValue="rakesh">{TIPSTERS.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}</Select>
              </Field>
              <Field label="Stock" name="instrument_id">
                <Select id="instrument_id" name="instrument_id" required defaultValue="">
                  <option value="" disabled>Pick a stock</option>
                  {instruments.filter((i) => i.first_day <= now.day).map((i) => <option key={i.id} value={i.id}>{i.code} · {i.name}</option>)}
                </Select>
              </Field>
              <Field label="Is it right?" name="mode">
                <Select id="mode" name="mode" required defaultValue="true">
                  <option value="true">True tip: the replay picks the direction</option>
                  <option value="fake">Fake tip: points the wrong way</option>
                  <option value="up">I’ll pick: says up</option>
                  <option value="down">I’ll pick: says down</option>
                </Select>
              </Field>
              <Field label="Plays out over" name="span">
                <Select id="span" name="span" required defaultValue="5">{SPANS.map((n) => <option key={n} value={n}>{n} trading days</option>)}</Select>
              </Field>
              <Field label="Their words (optional)" name="body" hint="Leave blank and the tipster says it in their own style. If you write it, pick Up or Down above. {STOCK} becomes the code.">
                <Textarea id="body" name="body" rows={3} maxLength={280} aria-describedby="body-hint" />
              </Field>
              <label className="flex min-h-9 items-center gap-2 text-sm">
                <input type="checkbox" name="announce" defaultChecked className="h-4 w-4 accent-orange" /> Notify every member
              </label>
            </ActionForm>
          </section>
        )}
      </div>
      <p className="text-sm text-muted">Tips are part of the game, not advice. <Link href="/market" className="underline underline-offset-4 hover:text-bone">Back to stocks</Link></p>
    </div>
  );
}

function Row({ t, staff }: { t: WhisperTip; staff: boolean }) {
  const who = WHO[t.tipster];
  const done = t.right != null;
  return (
    <li className="grid gap-x-8 gap-y-3 py-5 @2xl:grid-cols-[10rem_minmax(0,1fr)_10rem] @2xl:items-center">
      <div>
        <p className="font-display font-semibold">{who.name}</p>
        <p className="label text-[0.6875rem]">Day {t.day}</p>
      </div>
      <blockquote className={cx("m-0", done ? "text-muted" : "font-display text-lg md:text-xl")}>
        “{t.body}”
        <footer className="label mt-1.5 text-[0.6875rem]">
          <Link href={`/market/${t.code}`} className="hover:text-bone">{t.code}</Link> · says {t.up ? "up" : "down"}
        </footer>
      </blockquote>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 @2xl:flex-col @2xl:items-end @2xl:gap-1.5">
        {done ? (
          <>
            <span className={cx("inline-block -rotate-3 border-2 px-2.5 py-0.5 font-display text-sm font-bold uppercase tracking-[0.16em]", t.right ? "border-gold text-gold" : "border-red text-red")}>
              {t.right ? "Right" : "Wrong"}
            </span>
            <span className="num text-sm">{t.code} {pct(t.move!, 1)}</span>
            <span className="text-sm text-muted">
              {!t.takers ? (t.right ? "Nobody rode it" : "Nobody fell for it") : t.right ? `${t.takers} ${t.takers === 1 ? "member" : "members"} rode it` : `${t.takers} fell for it`}
              {t.mine ? " · you too" : !t.right ? " · you stayed out" : ""}
            </span>
          </>
        ) : (
          <>
            <span className="label text-gold">Playing out</span>
            <span className="text-sm text-muted">Stamped after Day {t.resolves}</span>
            {t.mine && <span className="text-sm text-bone">You acted on it</span>}
          </>
        )}
        {staff && (
          <ActionForm action={deleteTip} submit="Withdraw" variant="ghost" small quiet reset={false} confirm="Withdraw this tip? It disappears for everyone." className="contents">
            <input type="hidden" name="id" value={t.id} />
          </ActionForm>
        )}
      </div>
    </li>
  );
}
