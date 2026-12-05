import { notFound } from "next/navigation";
import { requireMe, isAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/server";
import { Field, Input, Notice, SectionTitle, Select, Tag } from "@/components/ui";
import { ActionForm } from "@/components/form";
import { getConfig, getNow } from "@/lib/market/data";
import { simTime } from "@/lib/market/clock";
import { ipoBoard } from "@/lib/market/ipo";
import { inr, price } from "@/lib/market/format";
import { pauseMarket, resetPortfolio, resumeMarket, saveMarketSettings, setGmp, startMarket } from "./actions";

export const metadata = { title: "Market · Admin" };

const EQUITY: [string, string][] = [
  ["brokerage_pct", "Brokerage %"], ["brokerage_min", "Brokerage minimum ₹"], ["brokerage_max", "Brokerage maximum ₹"],
  ["stt_delivery_pct", "STT delivery % (buy and sell)"], ["stt_intraday_sell_pct", "STT intraday % (sell)"],
  ["exchange_pct", "NSE transaction %"], ["sebi_pct", "SEBI fee %"], ["ipft_pct", "IPFT %"],
  ["stamp_delivery_pct", "Stamp duty delivery % (buy)"], ["stamp_intraday_pct", "Stamp duty intraday % (buy)"],
  ["dp_charge", "DP charge ₹ (delivery sell)"], ["square_off_fee", "Auto square-off fee ₹ (+GST)"],
];
const FO: [string, string][] = [
  ["brokerage_per_order", "Brokerage ₹ per order"], ["stt_futures_sell_pct", "STT futures % (sell)"], ["stt_options_sell_pct", "STT options % (sell, on premium)"],
  ["exchange_futures_pct", "NSE futures %"], ["exchange_options_pct", "NSE options % (on premium)"],
  ["stamp_futures_pct", "Stamp duty futures % (buy)"], ["stamp_options_pct", "Stamp duty options % (buy)"],
  ["ipft_futures_pct", "IPFT futures %"], ["ipft_options_pct", "IPFT options %"],
];

export default async function MarketAdmin() {
  if (!isAdmin(await requireMe())) notFound();
  const db = createAdminClient();
  const [{ clock, now }, cfg, accounts, instruments, board] = await Promise.all([
    getNow(), getConfig(),
    db.from("market_accounts").select("user_id, resets, profiles(display_name)").order("created_at"),
    db.from("market_instruments").select("id", { count: "exact", head: true }),
    ipoBoard(),
  ]);
  const ipos = board.ipos.filter((i) => i.phase !== "listed");
  const { rules, charges } = cfg;
  const running = now.status === "open" || now.status === "closed";

  return (
    <div className="flex flex-col gap-12">
      <section aria-labelledby="clock-h" className="grid gap-8 lg:grid-cols-[1fr_1fr]">
        <div>
          <SectionTitle id="clock-h">Replay clock</SectionTitle>
          <dl className="grid grid-cols-2 gap-px border border-line bg-line">
            {[
              ["Status", <Tag key="s" tone={now.status === "open" ? "orange" : now.status === "paused" ? "gold" : "default"}>{now.status}</Tag>],
              ["Day", now.day >= 1 ? `Day ${now.day}${now.status === "open" ? ` · ${simTime(now.minute)}` : ""}` : "—"],
              ["Days played", String(now.completed)],
              ["Days loaded", `${clock.total_days} · ${instruments.count ?? 0} stocks`],
            ].map(([k, v]) => (
              <div key={k as string} className="bg-night p-4"><dt className="label">{k}</dt><dd className="num mt-1">{v}</dd></div>
            ))}
          </dl>
          <p className="mt-3 text-sm text-muted">Four trading days play every day: 09:00, 12:00, 15:00 and 18:00 IST, three hours each, weekends included. Closed from 21:00 to 09:00.</p>
        </div>
        <div className="flex flex-col gap-6">
          {clock.total_days < 1 && <Notice tone="error">No market data is loaded. Run the market-load script first (see the README).</Notice>}
          {(now.status === "unstarted" || now.status === "pre") && clock.total_days > 0 && (
            <ActionForm action={startMarket} submit="Start the market" reset={false} confirm="Start the replay? Members can trade from the next slot.">
              <Field label="Start from day" name="day" hint="Day 1 is the first trading day in the data. The chosen day opens at the next slot boundary (09:00, 12:00, 15:00 or 18:00 IST).">
                <Input name="day" type="number" min={1} max={clock.total_days} defaultValue={1} className="num" />
              </Field>
            </ActionForm>
          )}
          {running && (
            <ActionForm action={pauseMarket} submit="Pause the market" variant="danger" reset={false}
              confirm="Pause now? If a day is in progress it ends at this minute: limit orders stop filling and intraday positions are squared off at the current price.">
              <p className="text-sm text-muted">Pausing stops the clock. A day in progress ends now and counts as played.</p>
            </ActionForm>
          )}
          {now.status === "paused" && (
            <ActionForm action={resumeMarket} submit={`Resume with Day ${clock.paused_day! + 1}`} reset={false}>
              <p className="text-sm text-muted">The next day opens at the next slot boundary.</p>
            </ActionForm>
          )}
        </div>
      </section>

      <section aria-labelledby="gmp-h">
        <SectionTitle id="gmp-h">IPO grey market</SectionTitle>
        <p className="-mt-2 mb-4 max-w-2xl text-sm text-muted">
          Each IPO on the board shows a computed GMP that drifts towards the real listing gain as listing day nears. Set your own figure (rupees per share, negative allowed) to show that instead, or clear it to go back to the computed one. Members never see that it was set by hand.
        </p>
        {ipos.length === 0 ? <p className="text-sm text-muted">No IPOs on the board right now.</p> : (
          <ul className="divide-y divide-line border-y border-line">
            {ipos.map((i) => (
              <li key={i.id} className="grid gap-3 py-4 md:grid-cols-[1fr_auto] md:items-end">
                <div>
                  <p className="font-display font-semibold">{i.code} <span className="font-sans text-sm font-normal text-muted">{i.name} · issue ₹{price(i.issue_price)} · {i.phase === "open" ? `bidding until Day ${i.close_day}` : i.phase === "upcoming" ? `opens Day ${i.open_day}` : `lists Day ${i.listing_day}`}</span></p>
                  <p className="num mt-1 text-sm">Showing {inr(i.gmp ?? 0)}{i.gmpManual ? <> <Tag tone="gold">Set by admin</Tag> <span className="text-muted">computed {inr(i.gmpAuto ?? 0)}</span></> : <span className="text-muted"> (computed)</span>}</p>
                </div>
                <ActionForm action={setGmp} submit="Set GMP" reset={false} small>
                  <input type="hidden" name="instrument_id" value={i.id} />
                  <div className="flex items-end gap-2">
                    <Field label={`GMP for ${i.code} (₹)`} name={`gmp-${i.id}`}>
                      <Input id={`gmp-${i.id}`} name="gmp" type="number" step="any" defaultValue={i.gmpManual ? (i.gmp ?? 0) / 100 : ""} placeholder={String((i.gmpAuto ?? 0) / 100)} className="num w-32" />
                    </Field>
                    {i.gmpManual && <button type="submit" name="clear" value="1" className="label min-h-11 px-2 text-muted underline underline-offset-4 hover:text-bone">Use computed</button>}
                  </div>
                </ActionForm>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="reset-h" className="max-w-2xl">
        <SectionTitle id="reset-h">Reset a portfolio</SectionTitle>
        <ActionForm action={resetPortfolio} submit="Reset portfolio" variant="danger" confirm="Reset this member's portfolio? Their holdings, orders and loan are cleared. This can't be undone.">
          <Field label="Member" name="user_id">
            <Select name="user_id" required defaultValue="">
              <option value="" disabled>Pick a member</option>
              {(accounts.data ?? []).map((a) => (
                <option key={a.user_id} value={a.user_id}>{(a.profiles as unknown as { display_name: string } | null)?.display_name}{a.resets ? ` (reset ×${a.resets})` : ""}</option>
              ))}
            </Select>
          </Field>
          <Field label="Reason" name="reason" hint="Kept in the audit log. The leaderboard shows the member was reset.">
            <Input name="reason" required maxLength={200} />
          </Field>
        </ActionForm>
      </section>

      <section aria-labelledby="rules-h">
        <SectionTitle id="rules-h">Rules and charges</SectionTitle>
        <p className="-mt-2 mb-6 max-w-2xl text-sm text-muted">Seeded with Groww’s published rates. Changes apply to orders placed after you save; past trades keep the charges they paid.</p>
        <ActionForm action={saveMarketSettings} submit="Save rules and charges" reset={false}>
          <fieldset className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <legend className="label mb-3 text-bone">Game rules</legend>
            <Num name="starting_cash" label="Starting cash ₹" value={rules.starting_cash / 100} />
            <Num name="loan_limit" label="Loan limit ₹" value={rules.loan_limit / 100} />
            <Num name="loan_rate_pct" label="Loan interest % per trading day" value={rules.loan_rate_pct} />
            <Num name="mis_leverage" label="Intraday leverage ×" value={rules.mis_leverage} />
          </fieldset>
          <fieldset className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <legend className="label mb-3 text-bone">Equity charges</legend>
            <Num name="gst_pct" label="GST % (on brokerage and fees)" value={charges.gst_pct} />
            {EQUITY.map(([k, l]) => <Num key={k} name={`equity.${k}`} label={l} value={(charges.equity as Record<string, number>)[k]} />)}
          </fieldset>
          <fieldset className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <legend className="label mb-3 text-bone">Futures and options charges (used from stage 3)</legend>
            {FO.map(([k, l]) => <Num key={k} name={`fo.${k}`} label={l} value={charges.fo[k]} />)}
          </fieldset>
        </ActionForm>
      </section>
    </div>
  );
}

const Num = ({ name, label, value }: { name: string; label: string; value: number }) => (
  <Field label={label} name={name}><Input name={name} type="number" step="any" min={0} required defaultValue={value} className="num" /></Field>
);
