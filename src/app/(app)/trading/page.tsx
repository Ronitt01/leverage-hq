import Link from "next/link";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { isAdmin, requireMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fmtMoney, fmtNum } from "@/lib/format";
import { ActionForm } from "@/components/form";
import { Button, ButtonLink, Delta, Empty, Field, Input, Notice, PageHeader, Panel, SectionTitle, Select, Tag, Textarea } from "@/components/ui";
import { LocalTime } from "@/components/local-time";
import { alpaca, AlpacaError, getCreds, missingEnv, tradingSettings, type Account, type AlpacaAsset, type Order, type Position } from "./_lib/alpaca";
import { checkAsset, SYMBOL_RE } from "./_lib/rules";
import { syncOrders, type ClubOrder } from "./_lib/sync";
import { cancelOrder, connectDemo, disconnect, saveReflection, startConnect } from "./actions";
import { Ticket } from "./ticket";

export const metadata: Metadata = { title: "Trading Lab" };

const CONNECT_MSG: Record<string, [tone: "success" | "error", text: string]> = {
  ok: ["success", "Paper account connected."],
  denied: ["error", "Connection cancelled at Alpaca. Nothing was linked."],
  invalid: ["error", "That connection link expired or didn’t match. Start again from this page."],
  failed: ["error", "Alpaca didn’t complete the connection. Try again in a moment."],
  unavailable: ["error", "The Trading Lab isn’t open yet."],
};
const DONE = new Set(["filled", "canceled", "expired", "rejected", "replaced"]);
const label = (s: string) => s.replace(/_/g, " ");

export default async function TradingPage({ searchParams }: PageProps<"/trading">) {
  const me = await requireMe();
  const sp = await searchParams;
  const { enabled, blocklist } = await tradingSettings();
  const admin = isAdmin(me);
  const moderator = admin || me.role === "trading_moderator";
  const flash = CONNECT_MSG[String(sp.connect ?? "")];

  const header = (
    <PageHeader eyebrow="Paper trading · private to you" title="Trading Lab">
      <ButtonLink href="/trading/journal" variant="secondary" small>Trade journal</ButtonLink>
      {moderator && <ButtonLink href="/trading/review" variant="secondary" small>Moderator review</ButtonLink>}
    </PageHeader>
  );

  if (!enabled && !admin)
    return (
      <div>
        {header}
        <Panel className="max-w-2xl">
          <Tag tone="orange">Coming soon</Tag>
          <h2 className="mt-4 text-2xl">Paper trading opens once Alpaca approves the club’s connection.</h2>
          <p className="mt-3 text-muted">
            You’ll link your own free Alpaca paper account, write a thesis before every buy, and trade US stocks with simulated money.
            Your account and trades stay private to you. Until then, sharpen your process in the Skill League.
          </p>
          <div className="mt-6"><ButtonLink href="/league" variant="secondary">Go to the Skill League</ButtonLink></div>
        </Panel>
      </div>
    );

  const db = await createClient();
  const { data: conn } = await db.from("alpaca_connections").select("mode, status, connected_at").eq("user_id", me.id).maybeSingle();
  const env = missingEnv();
  const canOauth = env.oauth.length === 0;
  const canDemo = admin && env.demo.length === 0;

  const top = (
    <>
      {header}
      {!enabled && <div className="mb-6"><Notice tone="info">Admin preview. Members see “coming soon” until the trading switch is turned on in Admin.</Notice></div>}
      {flash && <div className="mb-6"><Notice tone={flash[0]}>{flash[1]}</Notice></div>}
    </>
  );

  let creds: Awaited<ReturnType<typeof getCreds>> = null;
  let credsError = false;
  if (conn?.status === "connected") creds = await getCreds(me).catch(() => { credsError = true; return null; });

  if (!creds) {
    if (!canOauth && !canDemo)
      return <div>{top}<SetupState admin={admin} env={env} /></div>;
    const reconnect = conn?.status === "reconnect_required" || credsError;
    return (
      <div>
        {top}
        <Panel className="max-w-2xl">
          {reconnect ? <Tag tone="red">Reconnect required</Tag> : <Tag>Not connected</Tag>}
          <h2 className="mt-4 text-2xl">{reconnect ? "Alpaca stopped accepting this connection." : "Link your Alpaca paper account"}</h2>
          <p className="mt-3 text-muted">
            {reconnect
              ? "Your access may have been revoked or expired. Reconnect to keep trading; your journal and theses are safe."
              : "You’ll sign in at Alpaca and approve paper-trading access. The club app never sees your Alpaca password and can only trade with simulated money."}
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            {canOauth && (
              <form action={startConnect}><Button>{reconnect ? "Reconnect at Alpaca" : "Connect at Alpaca"}</Button></form>
            )}
            {canDemo && (
              <ActionForm action={connectDemo} submit="Use demo paper account" variant="secondary" className="flex flex-col gap-3" />
            )}
          </div>
          {canDemo && <p className="mt-4 text-sm text-muted">Demo mode uses the developer’s own paper account and is visible to admins only, until Alpaca approves the club app.</p>}
          {!canOauth && admin && <p className="mt-4 text-sm text-muted">Alpaca Connect isn’t configured, so members can’t link accounts yet. Missing: {env.oauth.join(", ")}.</p>}
        </Panel>
      </div>
    );
  }

  const api = alpaca(me, creds);
  const loaded = await Promise.all([api.account(), api.positions(), api.orders()]).catch((e: unknown) => e);
  if (!Array.isArray(loaded)) {
    const e = loaded;
    const auth = e instanceof AlpacaError && (e.status === 401 || e.status === 403);
    return (
      <div>
        {top}
        <Panel className="max-w-2xl">
          <Tag tone="red">{auth ? "Reconnect required" : "Alpaca unavailable"}</Tag>
          <h2 className="mt-4 text-2xl">{auth ? "Alpaca refused this connection." : "We couldn’t reach your paper account."}</h2>
          <p className="mt-3 text-muted">{e instanceof AlpacaError ? e.message : "Something went wrong talking to Alpaca."} Nothing was changed.</p>
          <div className="mt-6 flex flex-wrap gap-3">
            {auth && canOauth ? <form action={startConnect}><Button>Reconnect at Alpaca</Button></form> : <ButtonLink href="/trading" variant="secondary">Try again</ButtonLink>}
            <ActionForm action={disconnect} submit="Disconnect" variant="ghost" className="flex" confirm="Disconnect your paper account from the club app?" />
          </div>
        </Panel>
      </div>
    );
  }
  const [account, positions, orders] = loaded as [Account, Position[], Order[]];

  const { club, external, odd } = await syncOrders(me, orders, positions);
  const cash = Number(account.cash);
  const held = new Map(positions.filter((p) => p.side === "long").map((p) => [p.symbol, Number(p.qty)]));

  const [{ data: theses }, { data: reflected }] = await Promise.all([
    db.from("trade_theses").select("id, symbol, thesis, created_at").eq("user_id", me.id).order("created_at", { ascending: false }),
    db.from("reflections").select("thesis_id").eq("user_id", me.id),
  ]);
  const done = new Set((reflected ?? []).map((r) => r.thesis_id));
  const filled = (o: ClubOrder) => Number(o.filled_qty ?? 0) > 0;
  const toReflect = (theses ?? []).filter((t) =>
    !done.has(t.id) && !held.has(t.symbol)
    && club.some((o) => o.thesis_id === t.id && o.side === "buy" && filled(o))
    && club.some((o) => o.symbol === t.symbol && o.side === "sell" && filled(o) && o.created_at > t.created_at),
  );

  // Symbol lookup (GET ?symbol=) with server-side eligibility.
  const sym = typeof sp.symbol === "string" ? sp.symbol.trim().toUpperCase() : "";
  let lookupError = "";
  let found: { asset: AlpacaAsset; price: number | null } | null = null;
  if (sym && !SYMBOL_RE.test(sym)) lookupError = "Enter a US stock symbol like AAPL or BRK.B.";
  else if (sym) {
    const res = await Promise.all([api.asset(sym), api.lastPrice(sym)]).catch((e: unknown) => e);
    if (!Array.isArray(res))
      lookupError = res instanceof AlpacaError && res.status === 404 ? `${sym} wasn’t found at Alpaca.` : res instanceof AlpacaError ? res.message : "Lookup failed.";
    else {
      const [asset, last] = res as [AlpacaAsset, { price: number } | null];
      const check = checkAsset(asset, blocklist);
      if (check.ok) found = { asset, price: last?.price ?? null };
      else lookupError = check.reason;
    }
  }
  const sellThesis = found && (theses ?? []).find((t) => t.symbol === found.asset.symbol);
  const lookup: ReactNode = lookupError ? <Notice tone="error">{lookupError}</Notice> : found && (
    <Ticket symbol={found.asset.symbol} name={found.asset.name} price={found.price} cash={cash} positionQty={held.get(found.asset.symbol) ?? 0}
      orderKey={crypto.randomUUID()} thesis={sellThesis ? { id: sellThesis.id, text: sellThesis.thesis } : null} />
  );

  const open = orders.filter((o) => !DONE.has(o.status));
  const dayChange = Number(account.equity) - Number(account.last_equity);

  return (
    <div>
      {top}
      <div className="mb-6 flex flex-col gap-3">
        <Notice tone="info">
          Simulated trading on an Alpaca paper account: no real money. Prices come from IEX, a single exchange, so they can differ slightly
          from the full market, and paper fills may not match what would happen with real orders.
        </Notice>
        {(external.length > 0 || odd.length > 0) && (
          <Notice tone="error">
            We found {external.length > 0 && `${external.length} order${external.length === 1 ? "" : "s"} placed outside the club app`}
            {external.length > 0 && odd.length > 0 && " and "}
            {odd.length > 0 && `${odd.length} position${odd.length === 1 ? "" : "s"} the club rules don’t allow (short or non-stock)`}.
            Club trades should go through this page; trading moderators can see this activity.
          </Notice>
        )}
      </div>

      <section aria-labelledby="account" className="mb-10">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="account" className="label">Account · {creds.kind === "demo" ? "demo paper account" : "your paper account"}</h2>
          <ActionForm action={disconnect} submit="Disconnect" variant="ghost" small className="flex" confirm="Disconnect your paper account from the club app?" />
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-5 border-t border-line pt-5 md:grid-cols-4">
          <div className="col-span-2 md:col-span-1">
            <dt className="label">Equity</dt>
            <dd className="num mt-1 font-display text-4xl font-semibold text-orange">{fmtMoney(Number(account.equity))}</dd>
          </div>
          <div><dt className="label">Cash</dt><dd className="num mt-1 font-display text-2xl">{fmtMoney(cash)}</dd></div>
          <div><dt className="label">Buying power</dt><dd className="num mt-1 font-display text-2xl">{fmtMoney(Number(account.buying_power))}</dd></div>
          <div><dt className="label">Today</dt><dd className="mt-1 font-display text-2xl"><Delta value={dayChange} /></dd></div>
        </dl>
        <p className="mt-3 text-xs text-muted">Buys are checked against cash, not buying power: margin is not allowed in the club.</p>
      </section>

      {toReflect.length > 0 && (
        <section aria-labelledby="reflect" className="mb-10">
          <SectionTitle id="reflect">Reflect on closed trades</SectionTitle>
          <div className="grid gap-4 lg:grid-cols-2">
            {toReflect.map((t) => (
              <Panel key={t.id} as="article">
                <p className="font-display text-xl font-semibold">{t.symbol}</p>
                <p className="mt-1 line-clamp-2 text-sm text-muted">{t.thesis}</p>
                <ActionForm action={saveReflection} submit="Save reflection" className="mt-4 flex flex-col gap-4">
                  <input type="hidden" name="thesis_id" value={t.id} />
                  <Field label="What happened?" name={`outcome-${t.id}`}><Textarea id={`outcome-${t.id}`} name="outcome" rows={2} required maxLength={1000} /></Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Thesis was" name={`acc-${t.id}`}>
                      <Select id={`acc-${t.id}`} name="thesis_accuracy" required defaultValue="">
                        <option value="" disabled>Choose…</option>
                        <option value="right">Right</option>
                        <option value="partly">Partly right</option>
                        <option value="wrong">Wrong</option>
                      </Select>
                    </Field>
                    <Field label="Followed your plan?" name={`plan-${t.id}`}>
                      <Select id={`plan-${t.id}`} name="followed_plan" required defaultValue="">
                        <option value="" disabled>Choose…</option>
                        <option value="yes">Yes</option>
                        <option value="no">No</option>
                      </Select>
                    </Field>
                  </div>
                  <Field label="Lesson for next time" name={`lesson-${t.id}`}><Input id={`lesson-${t.id}`} name="lesson" required maxLength={500} /></Field>
                </ActionForm>
              </Panel>
            ))}
          </div>
        </section>
      )}

      <div className="md:hidden">
        <Notice tone="info">Use a larger screen to trade. Positions, orders and the order ticket are available on a laptop or desktop.</Notice>
      </div>

      <div className="hidden gap-10 md:grid lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-10">
          <section aria-labelledby="positions">
            <SectionTitle id="positions">Positions</SectionTitle>
            {positions.length ? (
              <div className="overflow-x-auto">
                <table className="data-table">
                  <thead><tr><th scope="col">Symbol</th><th scope="col" className="r">Shares</th><th scope="col" className="r">Avg cost</th><th scope="col" className="r">Last</th><th scope="col" className="r">Value</th><th scope="col" className="r">P/L</th><th scope="col" className="r">P/L %</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
                  <tbody>
                    {positions.map((p) => (
                      <tr key={p.symbol}>
                        <td className="font-display font-semibold">{p.symbol}{p.side !== "long" && <span className="ml-2"><Tag tone="red">{p.side}</Tag></span>}</td>
                        <td className="r num">{fmtNum(Number(p.qty), 4)}</td>
                        <td className="r num">{fmtMoney(Number(p.avg_entry_price))}</td>
                        <td className="r num">{fmtMoney(Number(p.current_price))}</td>
                        <td className="r num">{fmtMoney(Number(p.market_value))}</td>
                        <td className="r"><Delta value={Number(p.unrealized_pl)} /></td>
                        <td className="r"><Delta value={Number(p.unrealized_plpc) * 100} suffix="%" /></td>
                        <td className="r"><Link href={`/trading?symbol=${encodeURIComponent(p.symbol)}#ticket`} className="label text-bone underline-offset-4 hover:underline">Trade</Link></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty title="No positions yet">Look up a stock in the order ticket, write your thesis, and place your first paper trade.</Empty>
            )}
          </section>

          <section aria-labelledby="open">
            <SectionTitle id="open">Open orders</SectionTitle>
            {open.length ? (
              <div className="overflow-x-auto">
                <table className="data-table">
                  <thead><tr><th scope="col">Placed</th><th scope="col">Symbol</th><th scope="col">Side</th><th scope="col">Type</th><th scope="col" className="r">Shares</th><th scope="col" className="r">Limit</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
                  <tbody>
                    {open.map((o) => (
                      <tr key={o.id}>
                        <td><LocalTime iso={o.submitted_at} /></td>
                        <td className="font-display font-semibold">{o.symbol}</td>
                        <td className="capitalize">{o.side}</td>
                        <td className="capitalize">{o.type}</td>
                        <td className="r num">{o.qty ?? "—"}</td>
                        <td className="r num">{o.limit_price ? fmtMoney(Number(o.limit_price)) : "—"}</td>
                        <td><Tag tone="orange">{label(o.status)}</Tag></td>
                        <td className="r">
                          <ActionForm action={cancelOrder} submit="Cancel" variant="secondary" small className="flex flex-col items-end gap-2" confirm={`Cancel this ${o.side} order for ${o.symbol}?`}>
                            <input type="hidden" name="order_id" value={o.id} />
                          </ActionForm>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty title="No open orders">Day orders that haven’t filled show here until they fill, are cancelled, or expire at the close.</Empty>
            )}
          </section>

          <section aria-labelledby="history">
            <SectionTitle id="history">Club order history</SectionTitle>
            {club.length ? (
              <div className="overflow-x-auto">
                <table className="data-table">
                  <thead><tr><th scope="col">Placed</th><th scope="col">Symbol</th><th scope="col">Side</th><th scope="col">Type</th><th scope="col" className="r">Shares</th><th scope="col" className="r">Filled</th><th scope="col" className="r">Avg fill</th><th scope="col">Status</th></tr></thead>
                  <tbody>
                    {club.map((o) => (
                      <tr key={o.id}>
                        <td><LocalTime iso={o.created_at} /></td>
                        <td className="font-display font-semibold">{o.symbol}</td>
                        <td className="capitalize">{o.side}</td>
                        <td className="capitalize">{o.type}{o.limit_price ? ` ${fmtMoney(Number(o.limit_price))}` : ""}</td>
                        <td className="r num">{o.qty}</td>
                        <td className="r num">{fmtNum(Number(o.filled_qty ?? 0), 4)}</td>
                        <td className="r num">{o.filled_avg_price ? fmtMoney(Number(o.filled_avg_price)) : "—"}</td>
                        <td><Tag tone={o.status === "filled" ? "gold" : o.status === "failed" || o.status === "rejected" ? "red" : "default"}>{label(o.status)}</Tag></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty title="No club orders yet">Orders you place from this page are listed here with their Alpaca status.</Empty>
            )}
          </section>
        </div>

        <aside aria-labelledby="ticket" className="lg:sticky lg:top-6 lg:self-start">
          <Panel>
            <h2 id="ticket" className="label mb-4 text-bone">Order ticket</h2>
            <form method="get" action="/trading#ticket" className="mb-6 flex items-end gap-2">
              <Field label="Stock symbol" name="symbol" className="flex-1">
                <Input name="symbol" defaultValue={sym} required maxLength={7} autoComplete="off" spellCheck={false} placeholder="AAPL" className="uppercase" />
              </Field>
              <Button type="submit" variant="secondary">Look up</Button>
            </form>
            {lookup ?? <p className="text-sm text-muted">US common stocks on NYSE, Nasdaq and other major exchanges. No ETFs, funds, OTC, options or crypto.</p>}
          </Panel>
        </aside>
      </div>
    </div>
  );
}

function SetupState({ admin, env }: { admin: boolean; env: ReturnType<typeof missingEnv> }) {
  if (!admin)
    return (
      <Panel className="max-w-2xl">
        <Tag>Being set up</Tag>
        <h2 className="mt-4 text-2xl">The Trading Lab is being connected to Alpaca.</h2>
        <p className="mt-3 text-muted">Check back soon. Nothing is needed from you.</p>
      </Panel>
    );
  return (
    <Panel className="max-w-2xl">
      <Tag tone="orange">Setup needed</Tag>
      <h2 className="mt-4 text-2xl">Add the Alpaca settings to the server environment.</h2>
      <p className="mt-3 text-muted">Set these in <code>.env.local</code> (and in Vercel for production), then restart. Either group is enough to start.</p>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <EnvList title="Alpaca Connect (members)" vars={env.oauth} all={["ALPACA_CLIENT_ID", "ALPACA_CLIENT_SECRET", "APP_URL", "APP_ENCRYPTION_KEY"]} />
        <EnvList title="Demo account (admins only)" vars={env.demo} all={["ALPACA_DEMO_KEY_ID", "ALPACA_DEMO_SECRET_KEY"]} />
      </div>
      <p className="mt-6 text-sm text-muted">
        <code>APP_ENCRYPTION_KEY</code> is 32 random bytes, base64-encoded. The Connect app’s redirect URL is <code>APP_URL/api/alpaca/callback</code>.
        Only paper trading is ever used.
      </p>
    </Panel>
  );
}

function EnvList({ title, vars, all }: { title: string; vars: string[]; all: string[] }) {
  return (
    <div>
      <p className="label text-bone">{title}</p>
      <ul className="mt-2 flex flex-col gap-1.5 text-sm">
        {all.map((v) => (
          <li key={v} className="flex items-center justify-between gap-3 border-b border-line pb-1.5">
            <code className="min-w-0 break-words">{v}</code>
            {vars.includes(v) ? <Tag tone="red">Missing</Tag> : <Tag tone="gold">Set</Tag>}
          </li>
        ))}
      </ul>
    </div>
  );
}

