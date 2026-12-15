import Link from "next/link";
import { notFound } from "next/navigation";
import { requireMe } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/server";
import { Empty, SectionTitle, Tag } from "@/components/ui";
import { simTime } from "@/lib/market/clock";
import { getInstruments } from "@/lib/market/data";
import { fundAvailable, portfolio } from "@/lib/market/engine";
import { inr, orderText, price, qty as fmtQty, signed } from "@/lib/market/format";
import { PriceChart } from "../chart";
import { LivePrice } from "../live";
import { OrderTicket } from "../ticket";
import { CancelOrder, ShareTrade } from "../order-buttons";
import { DayStats } from "./day-stats";
import { CrowdBar } from "../club-ui";
import { CompanyMark } from "../company";
import { crowdNow } from "@/lib/market/floor";
import { MIN_CROWD } from "@/lib/market/club";

export async function generateMetadata({ params }: PageProps<"/market/[code]">) {
  return { title: `${(await params).code.toUpperCase()} · Market` };
}

export default async function Stock({ params }: PageProps<"/market/[code]">) {
  const me = await requireMe();
  const code = (await params).code.toUpperCase();
  const inst = (await getInstruments()).find((i) => i.code === code);
  if (!inst) notFound();
  const { book, ctx, live, available, opens } = await portfolio(me.id);
  const pos = { CNC: book.pos(inst.id, "CNC"), MIS: book.pos(inst.id, "MIS"), HOLD: book.pos(inst.id, "HOLD") };
  if (inst.first_day > ctx.now.day && !pos.CNC) notFound(); // not listed yet: don't reveal it

  const { data: fills } = await createAdminClient().from("market_orders")
    .select("id, side, product, type, qty, fill_price, day, filled_minute, status, reason, limit_price, shared_message_id")
    .eq("user_id", me.id).eq("instrument_id", inst.id).neq("status", "open").order("id", { ascending: false }).limit(8);
  const { data: about } = await createAdminClient().from("market_instruments").select("about").eq("id", inst.id).maybeSingle();
  const openOrders = book.open.filter((o) => o.status === "open" && o.instrument_id === inst.id);
  const last = live?.of(inst.id) ?? null;
  const notListed = inst.first_day > ctx.now.day;
  const crowd = notListed ? undefined : (await crowdNow(ctx.now)).get(inst.id);

  return (
    <div className="flex flex-col gap-10">
      <header className="flex flex-wrap items-end justify-between gap-6">
        <div className="max-w-2xl">
          <Link href="/market" className="label hover:text-bone">← All stocks</Link>
          <div className="mt-2 flex items-center gap-4">
            <CompanyMark code={inst.code} name={inst.name} size="lg" />
            <div>
              <h1 className="flex flex-wrap items-center gap-3 text-3xl md:text-[2.5rem]">{inst.code} <Tag>{inst.sector}</Tag></h1>
              <p className="mt-1 text-muted">{inst.name}</p>
            </div>
          </div>
          {about?.about && <p className="mt-4">{about.about}</p>}
        </div>
        {notListed ? <p className="text-muted">Starts trading on a later day</p> : <LivePrice id={inst.id} size="lg" />}
      </header>

      {!notListed && <PriceChart key={inst.id} id={inst.id} title={inst.code} />}

      <div className="grid gap-8 lg:grid-cols-[1fr_22rem]">
        <div className="flex min-w-0 flex-col gap-10">
          {!notListed && <DayStats id={inst.id} />}
          <section aria-labelledby="orders-h">
            <SectionTitle id="orders-h" action={<Link href="/market/portfolio" className="label hover:text-bone">All orders</Link>}>Your orders in {inst.code}</SectionTitle>
            {!openOrders.length && !fills?.length ? (
              <Empty title="No orders yet">Orders you place here show up in this list.</Empty>
            ) : (
              <ul className="divide-y divide-line border-y border-line">
                {openOrders.map((o) => (
                  <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <span><Tag tone="orange">Open</Tag> <span className="ml-2">{orderText(o)} at ₹{price(o.limit_price!)}{o.trail ? " · trailing" : ""} · {o.product === "MIS" ? "intraday" : o.product === "HOLD" ? "takeover" : "delivery"}{(o.stop_price || o.target_price) && <span className="text-muted"> · then {[o.stop_price && `stop ₹${price(o.stop_price)}`, o.target_price && `target ₹${price(o.target_price)}`].filter(Boolean).join(", ")}</span>}</span></span>
                    <CancelOrder id={o.id!} />
                  </li>
                ))}
                {fills?.map((o) => (
                  <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <span className="text-sm">
                      <span className="label mr-2">Day {o.day}{o.filled_minute != null && ` · ${simTime(Number(o.filled_minute))}`}</span>
                      {o.status === "filled"
                        ? <>{o.side === "buy" ? "Bought" : "Sold"} {fmtQty(o.qty)} at ₹{price(o.fill_price!)} · {inr(o.fill_price! * o.qty)}{o.reason === "square_off" && " · auto square-off"}</>
                        : <span className="text-muted">{orderText(o)} at ₹{price(o.limit_price ?? 0)} · {o.reason === "expired" ? "expired" : "cancelled"}</span>}
                    </span>
                    {o.status === "filled" && !o.reason && <ShareTrade id={o.id} shared={!!o.shared_message_id} />}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
        <div className="flex flex-col gap-6">
          {!notListed && (
            <OrderTicket id={inst.id} code={inst.code} available={available} fund={fundAvailable(book, ctx)} held={{ CNC: pos.CNC?.qty ?? 0, MIS: pos.MIS?.qty ?? 0, HOLD: pos.HOLD?.qty ?? 0 }} charges={ctx.charges} leverage={ctx.rules.mis_leverage} adv={ctx.adv[inst.id]} />
          )}
          <section aria-labelledby="pos-h">
            <SectionTitle id="pos-h">Your position</SectionTitle>
            {!pos.CNC && !pos.MIS && !pos.HOLD ? (
              <Empty title={`You don’t hold ${inst.code}`} />
            ) : (
              <dl className="divide-y divide-line border-y border-line">
                {(["CNC", "MIS", "HOLD"] as const).map((p) => {
                  const x = pos[p];
                  if (!x) return null;
                  const px = last ?? opens.get(inst.id) ?? x.avg_price;
                  const pl = (px - x.avg_price) * x.qty;
                  return (
                    <div key={p} className="grid grid-cols-2 gap-1 py-3 text-sm">
                      <dt className="label col-span-2">{p === "CNC" ? "Delivery" : p === "MIS" ? "Intraday" : "Takeover stake"}</dt>
                      <dt className="text-muted">{x.qty < 0 ? "Short" : "Shares"}</dt><dd className="num text-right">{fmtQty(Math.abs(x.qty))}</dd>
                      <dt className="text-muted">Average price</dt><dd className="num text-right">₹{price(x.avg_price)}</dd>
                      <dt className="text-muted">Profit / loss</dt><dd className={`num text-right ${pl >= 0 ? "text-bone" : "text-red"}`}>{signed(Math.round(pl))}</dd>
                    </div>
                  );
                })}
              </dl>
            )}
            {(pos.CNC || (pos.MIS && ctx.now.status === "open")) && (
              <p className="mt-3 text-sm text-muted">In this trade? <Link href="/market/theses" className="underline underline-offset-4 hover:text-bone">Post your thesis</Link> and let the replay score it.</p>
            )}
          </section>
          {!notListed && (
            <section aria-labelledby="crowd-h">
              <SectionTitle id="crowd-h" action={<Link href="/market/floor" className="label hover:text-bone">The floor</Link>}>The club</SectionTitle>
              {crowd && crowd.members >= MIN_CROWD ? (
                <>
                  <p className="mb-3 text-sm text-muted"><span className="num text-bone">{crowd.members}</span> members hold {inst.code}{ctx.now.status === "open" ? " right now" : " into the next open"}.</p>
                  <CrowdBar c={crowd} />
                </>
              ) : (
                <p className="text-sm text-muted">Fewer than {MIN_CROWD} members hold {inst.code}, so the crowd stays hidden.</p>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
