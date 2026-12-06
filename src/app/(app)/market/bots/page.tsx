import Link from "next/link";
import { can, requireMe } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/server";
import { ActionForm } from "@/components/form";
import { Empty, Field, Input, SectionTitle, Select, Tag, cx } from "@/components/ui";
import { getInstruments, getNow } from "@/lib/market/data";
import type { BotRules } from "@/lib/market/club";
import { league, MAX_BOTS } from "@/lib/market/bots";
import { licencesOf } from "@/lib/market/funds";
import { inr, pct, price as fmtPrice } from "@/lib/market/format";
import { createBotAction, retireBotAction } from "../club-actions";
import { LicenceAdmin } from "../club-ui";

export const metadata = { title: "Bot league · Market" };

const WHY = { stop: "stop", target: "target", time: "time up", signal: "signal" } as Record<string, string>;
function rulesText(r: BotRules, code: (id: number) => string) {
  const e = r.entry;
  const when = e.kind === "cross" ? `the ${e.fast}-day average crosses above the ${e.slow}-day`
    : e.kind === "rsi" ? `RSI (14) drops below ${e.below}`
    : e.kind === "breakout" ? `it closes above its ${e.days}-day high`
    : `it closes down ${e.pct}% or more on the day`;
  return `Buys ${r.universe.map(code).join(", ")} when ${when}, ${r.size}% of the book a time. Out at −${r.stop}%, +${r.target}% or after ${r.hold} day${r.hold === 1 ? "" : "s"}.`;
}

export default async function Bots() {
  const me = await requireMe();
  const staff = can(me, ["trading_moderator"]);
  const { now } = await getNow();
  const [bots, lic, insts, people] = await Promise.all([league(now), licencesOf(me.id), getInstruments(), createAdminClient().from("profiles").select("id, display_name")]);
  const name = new Map((people.data ?? []).map((p) => [p.id, p.display_name]));
  const code = (id: number) => insts.find((i) => i.id === id)?.code ?? `#${id}`;
  const builder = lic.has("bot_builder");
  const live = bots.filter((b) => b.owner_id === me.id && b.retired_day == null).length;

  return (
    <div className="flex flex-col gap-12">
      <header className="max-w-2xl">
        <h1 className="text-3xl md:text-[2.5rem]">Bot league</h1>
        <p className="mt-3 text-muted">Trading rules, run without a human. Each bot starts with the same cash as a member and trades a paper book on the replay’s daily prices from the day it goes live. Bots are built by members with a bot builder’s licence.</p>
      </header>

      <div className={cx("grid gap-12", (builder || staff) && "lg:grid-cols-[minmax(0,1fr)_22rem]")}>
        <section aria-labelledby="league-h" className="min-w-0">
          <SectionTitle id="league-h">Standings</SectionTitle>
          {bots.length ? (
            <ol className="@container divide-y divide-line border-y border-line">
              {bots.map((b, i) => {
                const recent = b.trades.slice(-5).reverse();
                const holding = b.trades.filter((t) => t.out_day == null);
                return (
                  <li key={b.id} className="py-4">
                    <div className="grid grid-cols-[2rem_1fr_auto] items-center gap-3">
                      <span className={cx("num text-center text-xl font-bold", i < 3 ? "text-orange" : "text-muted")}>{i + 1}</span>
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="font-display text-lg font-semibold">{b.name}</span>
                          {b.retired_day != null && <Tag>Retired</Tag>}
                          {b.owner_id === me.id && <Tag tone="orange">Yours</Tag>}
                        </span>
                        <span className="block text-sm text-muted">by {name.get(b.owner_id) ?? "Former member"} · {b.days} day{b.days === 1 ? "" : "s"} live</span>
                      </span>
                      <span className="text-right">
                        <span className={cx("num block text-lg", b.ret >= 0 ? "text-bone" : "text-red")}>{pct(b.ret)}</span>
                        <span className="num block text-sm text-muted">{inr(b.worth)}</span>
                      </span>
                    </div>
                    <details className="group mt-2 pl-11">
                      <summary className="flex min-h-9 cursor-pointer items-center gap-2 text-sm text-muted hover:text-bone">
                        <span aria-hidden className="transition-transform duration-150 group-open:rotate-90">›</span>
                        {b.trades.length} trade{b.trades.length === 1 ? "" : "s"}{b.winRate != null && ` · ${Math.round(b.winRate * 100)}% won`} · worst drop {pct(-b.maxDrawdown, 1)}
                      </summary>
                      <p className="mt-2 text-sm">{rulesText(b.rules, code)}</p>
                      {holding.length > 0 && <p className="mt-2 text-sm text-muted">Holding {holding.map((t) => code(t.id)).join(", ")}.</p>}
                      {recent.length > 0 && (
                        <ul className="num mt-2 flex flex-col gap-1 text-sm text-muted">
                          {recent.map((t) => (
                            <li key={`${t.id}:${t.in_day}`}>
                              <Link href={`/market/${code(t.id)}`} className="text-bone hover:text-orange">{code(t.id)}</Link> bought Day {t.in_day} at ₹{fmtPrice(t.entry)}
                              {t.exit != null && <>, sold Day {t.out_day} at ₹{fmtPrice(t.exit)} ({WHY[t.why!]}) <span className={t.pnl! >= 0 ? "text-bone" : "text-red"}>{inr(t.pnl!)}</span></>}
                            </li>
                          ))}
                        </ul>
                      )}
                      {b.owner_id === me.id && b.retired_day == null && (
                        <ActionForm action={retireBotAction} submit="Retire this bot" variant="ghost" small reset={false} confirm={`Retire ${b.name}? It stops trading for good; its record stays.`} className="mt-3 flex flex-col gap-2">
                          <input type="hidden" name="id" value={b.id} />
                        </ActionForm>
                      )}
                    </details>
                  </li>
                );
              })}
            </ol>
          ) : (
            <Empty title="No bots yet" plate={null}>The league starts when a licensed builder puts the first bot live.</Empty>
          )}
        </section>

        {(builder || staff) && (
          <div className="flex min-w-0 flex-col gap-12 self-start">
            {builder && (
              <section aria-labelledby="build-h" className="border border-line p-4 md:p-5">
                <h2 id="build-h" className="font-display text-lg">Build a bot</h2>
                <p className="mt-1 mb-4 text-sm text-muted">{live >= MAX_BOTS ? `You have ${MAX_BOTS} bots live. Retire one to build another.` : `Rules only. It reads the last close and trades from the next open. Up to ${MAX_BOTS} live at once.`}</p>
                {live < MAX_BOTS && (
                  <ActionForm action={createBotAction} submit="Put it live" reset={false}>
                    <Field label="Name" name="name"><Input name="name" required minLength={3} maxLength={30} autoComplete="off" /></Field>
                    <Field label="Stocks" name="universe" hint="1 to 10 codes, separated by commas.">
                      <Input name="universe" required autoComplete="off" placeholder={insts.slice(0, 3).map((i) => i.code).join(", ")} aria-describedby="universe-hint" />
                    </Field>
                    <Field label="Buys when" name="entry">
                      <Select id="entry" name="entry" required defaultValue="cross">
                        <option value="cross">Fast average crosses above slow</option>
                        <option value="rsi">RSI (14) drops below a level</option>
                        <option value="breakout">Closes above its N-day high</option>
                        <option value="dip">Closes down X% on the day</option>
                      </Select>
                    </Field>
                    <fieldset className="grid grid-cols-2 gap-3 border border-line p-3">
                      <legend className="label px-1">Signal settings (only the chosen one is used)</legend>
                      <Field label="Fast days" name="fast"><Input name="fast" inputMode="numeric" defaultValue="10" /></Field>
                      <Field label="Slow days" name="slow"><Input name="slow" inputMode="numeric" defaultValue="30" /></Field>
                      <Field label="RSI level" name="below"><Input name="below" inputMode="numeric" defaultValue="30" /></Field>
                      <Field label="High of N days" name="days"><Input name="days" inputMode="numeric" defaultValue="20" /></Field>
                      <Field label="Dip %" name="pct"><Input name="pct" inputMode="numeric" defaultValue="4" /></Field>
                    </fieldset>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="Stop-loss %" name="stop"><Input name="stop" inputMode="numeric" defaultValue="5" required /></Field>
                      <Field label="Target %" name="target"><Input name="target" inputMode="numeric" defaultValue="10" required /></Field>
                      <Field label="Most days held" name="hold"><Input name="hold" inputMode="numeric" defaultValue="10" required /></Field>
                      <Field label="Each buy, % of book" name="size"><Input name="size" inputMode="numeric" defaultValue="20" required /></Field>
                    </div>
                  </ActionForm>
                )}
              </section>
            )}
            {staff && <LicenceAdmin kind="bot_builder" blurb="Builders are internal members you trust to put bots on the board." />}
          </div>
        )}
      </div>
    </div>
  );
}
