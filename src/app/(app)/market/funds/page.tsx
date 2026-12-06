import { can, requireMe } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/server";
import { ActionForm } from "@/components/form";
import { Avatar, Empty, Field, Input, SectionTitle, Textarea, cx } from "@/components/ui";
import { fundNavs, portfolio } from "@/lib/market/engine";
import { fundExit, NAV_START, twoInARow } from "@/lib/market/club";
import { funds, licencesOf, thisWeek, weekWinners } from "@/lib/market/funds";
import { inr, pct, signed } from "@/lib/market/format";
import { applyAction, decideAction, investAction, launchFundAction, withdrawAction } from "../club-actions";
import { LicenceAdmin } from "../club-ui";

export const metadata = { title: "Funds · Market" };

const weekLabel = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

export default async function Funds() {
  const me = await requireMe();
  const staff = can(me, ["trading_moderator"]);
  const db = createAdminClient();
  const [list, mineLic, winners, pf, people, apps] = await Promise.all([
    funds(), licencesOf(me.id), weekWinners(), portfolio(me.id),
    db.from("profiles").select("id, display_name"),
    db.from("market_fund_applications").select("user_id, pitch, status, created_at").order("created_at"),
  ]);
  const name = new Map((people.data ?? []).map((p) => [p.id, p.display_name]));
  const nav = list.length ? await fundNavs(list.map((f) => f.id)) : null;
  const completed = pf.ctx.now.completed;
  const week = thisWeek();
  const own = list.find((f) => f.manager_id === me.id);
  const myApp = (apps.data ?? []).find((a) => a.user_id === me.id);
  const pending = (apps.data ?? []).filter((a) => a.status === "pending");
  const eligible = twoInARow(winners, me.id);

  return (
    <div className="flex flex-col gap-12">
      <header className="max-w-2xl">
        <h1 className="text-3xl md:text-[2.5rem]">Funds</h1>
        <p className="mt-3 text-muted">Back the club’s best traders. A fund follows its manager’s own portfolio: units start at ₹100 and move with their net worth at every close. Money put in comes out from the next week, and the manager keeps a cut of any profit when it does.</p>
      </header>

      <div className={cx("grid gap-12", "lg:grid-cols-[minmax(0,1fr)_22rem]")}>
        <section aria-labelledby="funds-h" className="min-w-0">
          <SectionTitle id="funds-h">Open funds</SectionTitle>
          {list.length ? (
            <ul className="@container divide-y divide-line border-y border-line">
              {list.map((f) => {
                const unit = nav!(f.id, completed);
                const aum = f.stakes.reduce((s, x) => s + x.units * unit, 0);
                const stake = f.stakes.find((s) => s.user_id === me.id);
                const exit = stake && fundExit(stake.units, unit, stake.cost, f.fee_pct);
                const manager = name.get(f.manager_id) ?? "Former member";
                return (
                  <li key={f.id} className="grid gap-x-8 gap-y-4 py-5 @2xl:grid-cols-[minmax(0,1fr)_16rem]">
                    <div className="min-w-0">
                      <p className="font-display text-xl font-semibold">{f.name}</p>
                      <p className="mt-1 flex items-center gap-2 text-sm text-muted"><Avatar name={manager} />Run by {manager}{f.manager_id === me.id && " (you)"} · {f.fee_pct}% of profits</p>
                      <dl className="num mt-3 grid grid-cols-3 gap-3 text-sm">
                        <div><dt className="label">Unit</dt><dd className="text-lg text-bone">₹{(unit / 100).toFixed(2)}</dd></div>
                        <div><dt className="label">Since launch</dt><dd className={cx("text-lg", unit >= NAV_START ? "text-bone" : "text-red")}>{pct(unit / NAV_START - 1)}</dd></div>
                        <div><dt className="label">Invested</dt><dd className="text-lg text-bone">{inr(Math.round(aum))}</dd><dd className="text-muted">{f.stakes.length} investor{f.stakes.length === 1 ? "" : "s"}</dd></div>
                      </dl>
                    </div>
                    <div className="flex flex-col gap-3">
                      {stake && exit ? (
                        <>
                          <p className="text-sm">Your units are worth <span className="num text-bone">{inr(exit.value)}</span> <span className={cx("num", exit.value >= stake.cost ? "text-muted" : "text-red")}>({signed(exit.value - stake.cost)})</span></p>
                          {stake.in_week >= week ? (
                            <p className="text-sm text-muted">You can take it out from next Monday.</p>
                          ) : (
                            <ActionForm action={withdrawAction} submit={`Take out ${inr(exit.payout)}`} variant="secondary" small reset={false}
                              confirm={`Take everything out of ${f.name}? You get ${inr(exit.payout)}${exit.fee ? ` after the manager's ${inr(exit.fee)} fee` : ""}.`}>
                              <input type="hidden" name="fund_id" value={f.id} />
                            </ActionForm>
                          )}
                        </>
                      ) : null}
                      {f.manager_id !== me.id && !own && unit > 0 && (
                        <ActionForm action={investAction} submit={stake ? "Add money" : "Invest"} small className="flex flex-col gap-2">
                          <Field label="Amount (₹)" name={`amount-${f.id}`}>
                            <Input id={`amount-${f.id}`} name="amount" inputMode="decimal" required autoComplete="off" placeholder="10,000" />
                          </Field>
                          <input type="hidden" name="fund_id" value={f.id} />
                        </ActionForm>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <Empty title="No funds yet" plate={null}>The first one opens when a member earns a fund manager’s licence.</Empty>
          )}
          <p className="mt-3 text-sm text-muted">Available to invest: <span className="num text-bone">{inr(Math.max(0, pf.available))}</span>. Fund units count in your net worth at the last close.</p>
        </section>

        <div className="flex min-w-0 flex-col gap-12 self-start">
          <section aria-labelledby="licence-h" className="border border-line p-4 md:p-5">
            <h2 id="licence-h" className="font-display text-lg">Run a fund</h2>
            {own ? (
              <p className="mt-1 text-sm text-muted">You run {own.name}. Trade your own portfolio: its unit price follows your net worth at every close.</p>
            ) : mineLic.has("fund_manager") ? (
              <>
                <p className="mt-1 mb-4 text-sm text-muted">You hold a fund manager’s licence. Launching a fund puts your own portfolio’s results on show to investors.</p>
                <ActionForm action={launchFundAction} submit="Launch the fund">
                  <Field label="Fund name" name="name"><Input name="name" required minLength={3} maxLength={40} autoComplete="off" /></Field>
                  <Field label="Your share of profits (%)" name="fee" hint="0 to 30. Taken only from profit, when investors take money out.">
                    <Input name="fee" inputMode="numeric" defaultValue="20" required aria-describedby="fee-hint" />
                  </Field>
                </ActionForm>
              </>
            ) : myApp?.status === "pending" ? (
              <p className="mt-1 text-sm text-muted">Your application is with the reviewers.</p>
            ) : eligible ? (
              <>
                <p className="mt-1 mb-4 text-sm text-muted">You finished #1 on the weekly board two weeks running, so you can apply for a fund manager’s licence.{myApp?.status === "rejected" && " Your last application was turned down; you can try again."}</p>
                <ActionForm action={applyAction} submit="Apply">
                  <Field label="How would you run it?" name="pitch" hint="20 to 600 characters. Admins and trading moderators read this.">
                    <Textarea id="pitch" name="pitch" rows={4} minLength={20} maxLength={600} required aria-describedby="pitch-hint" />
                  </Field>
                </ActionForm>
              </>
            ) : (
              <p className="mt-1 text-sm text-muted">Managers are licensed. Finish #1 on the weekly board two weeks in a row, then apply here.</p>
            )}
          </section>

          <section aria-labelledby="winners-h">
            <SectionTitle id="winners-h">Weekly #1s</SectionTitle>
            {winners.length ? (
              <ol className="divide-y divide-line border-y border-line">
                {winners.slice(-8).reverse().map((w) => (
                  <li key={w.week_start} className={cx("grid grid-cols-[6rem_1fr_auto] items-baseline gap-3 py-2.5", w.user_id === me.id && "bg-raise")}>
                    <span className="label">{weekLabel(w.week_start)}</span>
                    <span className="truncate">{w.user_id ? name.get(w.user_id) ?? "Former member" : "Nobody"}</span>
                    <span className="num text-sm text-muted">{signed(w.gain)}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <Empty title="No finished weeks yet" plate={null}>Each week’s #1 is recorded once the week ends.</Empty>
            )}
          </section>

          {staff && (
            <section aria-labelledby="apps-h" className="border border-line p-4 md:p-5">
              <h2 id="apps-h" className="font-display text-lg">Applications</h2>
              <p className="mt-1 mb-4 text-sm text-muted">Only admins and trading moderators see this.</p>
              {pending.length ? (
                <ul className="divide-y divide-line border-y border-line">
                  {pending.map((a) => (
                    <li key={a.user_id} className="flex flex-col gap-2 py-3">
                      <p className="font-semibold">{name.get(a.user_id) ?? "Former member"}</p>
                      <p className="whitespace-pre-wrap break-words text-sm text-muted">{a.pitch}</p>
                      <div className="flex gap-2">
                        {(["approve", "reject"] as const).map((d) => (
                          <ActionForm key={d} action={decideAction} submit={d === "approve" ? "Approve" : "Turn down"} variant={d === "approve" ? "secondary" : "ghost"} small reset={false} className="contents">
                            <input type="hidden" name="user_id" value={a.user_id} />
                            <input type="hidden" name="decision" value={d} />
                          </ActionForm>
                        ))}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">No applications waiting.</p>
              )}
            </section>
          )}
          {staff && <LicenceAdmin kind="fund_manager" blurb="Approving an application grants this too. You can also grant it directly." />}
        </div>
      </div>
    </div>
  );
}
