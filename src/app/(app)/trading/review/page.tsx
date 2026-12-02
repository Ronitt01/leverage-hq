import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isAdmin, requireMe } from "@/lib/auth";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { fmtMoney } from "@/lib/format";
import { ButtonLink, Empty, PageHeader, SectionTitle, Tag } from "@/components/ui";
import { LocalTime } from "@/components/local-time";

export const metadata: Metadata = { title: "Trading review" };

type ExternalMeta = { symbol?: string; side?: string; qty?: string | null; status?: string; asset_class?: string };

/** Moderator view: club order activity and orders placed outside the app. Theses and account balances stay private. */
export default async function ReviewPage() {
  const me = await requireMe();
  if (!isAdmin(me) && me.role !== "trading_moderator") notFound();

  const db = await createClient(); // club_orders RLS lets moderators read every member's orders
  const [{ data: orders }, { data: external }] = await Promise.all([
    db.from("club_orders").select("id, user_id, symbol, side, type, qty, status, filled_qty, filled_avg_price, created_at").order("created_at", { ascending: false }).limit(100),
    // audit_logs is admin-only under RLS; the role check above gates this service-role read to the one action moderators need.
    createAdminClient().from("audit_logs").select("id, actor_id, target_id, metadata, created_at").eq("action", "trading.external_activity").order("created_at", { ascending: false }).limit(100),
  ]);
  const ids = [...new Set([...(orders ?? []).map((o) => o.user_id), ...(external ?? []).map((e) => e.actor_id)].filter((x): x is string => !!x))];
  const { data: people } = ids.length ? await db.from("profiles").select("id, display_name").in("id", ids) : { data: [] };
  const name = (id: string | null) => people?.find((p) => p.id === id)?.display_name ?? "Former member";

  return (
    <div>
      <PageHeader eyebrow="Trading Lab · moderators" title="Trading review">
        <ButtonLink href="/trading" variant="secondary" small>Back to Trading Lab</ButtonLink>
      </PageHeader>
      <p className="mb-8 max-w-2xl text-muted">Order activity across the club. Theses, journals and account balances stay private to each member.</p>

      <section aria-labelledby="external" className="mb-10">
        <SectionTitle id="external">Activity outside the club app</SectionTitle>
        {external?.length ? (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead><tr><th scope="col">Seen</th><th scope="col">Member</th><th scope="col">Symbol</th><th scope="col">Side</th><th scope="col" className="r">Shares</th><th scope="col">Asset</th><th scope="col">Status</th></tr></thead>
              <tbody>
                {external.map((e) => {
                  const m = (e.metadata ?? {}) as ExternalMeta;
                  return (
                    <tr key={e.id}>
                      <td><LocalTime iso={e.created_at} /></td>
                      <td>{name(e.actor_id)}</td>
                      <td className="font-display font-semibold">{m.symbol ?? "—"}</td>
                      <td className="capitalize">{m.side ?? "—"}</td>
                      <td className="r num">{m.qty ?? "—"}</td>
                      <td>{m.asset_class === "us_equity" ? "Stock" : <Tag tone="red">{m.asset_class ?? "unknown"}</Tag>}</td>
                      <td>{m.status?.replace(/_/g, " ") ?? "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title="Nothing outside the app">Orders a member places directly at Alpaca show here the next time they open the Trading Lab.</Empty>
        )}
      </section>

      <section aria-labelledby="club">
        <SectionTitle id="club">Recent club orders</SectionTitle>
        {orders?.length ? (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead><tr><th scope="col">Placed</th><th scope="col">Member</th><th scope="col">Symbol</th><th scope="col">Side</th><th scope="col">Type</th><th scope="col" className="r">Shares</th><th scope="col" className="r">Avg fill</th><th scope="col">Status</th></tr></thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.id}>
                    <td><LocalTime iso={o.created_at} /></td>
                    <td>{name(o.user_id)}</td>
                    <td className="font-display font-semibold">{o.symbol}</td>
                    <td className="capitalize">{o.side}</td>
                    <td className="capitalize">{o.type}</td>
                    <td className="r num">{o.qty}</td>
                    <td className="r num">{o.filled_avg_price ? fmtMoney(Number(o.filled_avg_price)) : "—"}</td>
                    <td><Tag tone={o.status === "filled" ? "gold" : o.status === "failed" || o.status === "rejected" ? "red" : "default"}>{o.status.replace(/_/g, " ")}</Tag></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title="No club orders yet">Once members start paper trading, their orders appear here.</Empty>
        )}
      </section>
    </div>
  );
}
