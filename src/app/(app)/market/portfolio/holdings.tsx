"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { cx } from "@/components/ui";
import { inr, pct, price, qty as fmtQty, signed } from "@/lib/market/format";
import { useLive } from "../live";

type Row = { id: number; code: string; name: string; qty: number; avg: number; pending?: number };

/** Holdings or intraday positions, valued with live prices. */
export function Positions({ rows, intraday }: { rows: Row[]; intraday?: boolean }) {
  const q = useLive().live?.q ?? {};
  const px = (r: Row) => q[r.id]?.[0] ?? r.pending ?? r.avg;
  // intraday shows exposure (the size of the bet, long or short); delivery shows what the shares are worth
  const worth = (r: Row) => Math.abs(px(r) * r.qty);
  const shares = (r: Row) => (r.qty < 0 ? `Short ${fmtQty(-r.qty)}` : fmtQty(r.qty));
  const total = rows.reduce((s, r) => s + worth(r), 0);
  const pl = rows.reduce((s, r) => s + (px(r) - r.avg) * r.qty, 0);
  return (
    <>
      <ul className="divide-y divide-line border-y border-line md:hidden">
        {rows.map((r) => {
          const p = (px(r) - r.avg) * r.qty;
          return (
            <li key={r.id}>
              <Link href={`/market/${r.code}`} className="flex items-center justify-between gap-4 py-3">
                <span><span className="block font-display font-semibold">{r.code}</span><span className="text-sm text-muted">{shares(r)} at ₹{price(r.avg)}</span></span>
                <span className="num text-right"><span className="block">{inr(Math.round(worth(r)))}</span><span className={cx("text-sm", p >= 0 ? "text-bone" : "text-red")}>{signed(Math.round(p))}</span></span>
              </Link>
            </li>
          );
        })}
      </ul>
      <table className="data-table hidden md:table">
        <thead><tr><th>Stock</th><th className="r">Shares</th><th className="r">Avg price</th><th className="r">Price</th><th className="r">Today</th><th className="r">{intraday ? "Exposure" : "Value"}</th><th className="r">Profit / loss</th></tr></thead>
        <tbody>
          {rows.map((r) => {
            const live = q[r.id], p = (px(r) - r.avg) * r.qty;
            return (
              <tr key={r.id}>
                <td><Link href={`/market/${r.code}`} className="font-display font-semibold hover:text-orange">{r.code}</Link><span className="block text-sm text-muted">{r.name}</span></td>
                <td className="r num">{shares(r)}</td>
                <td className="r num">{price(r.avg)}</td>
                <td className="r num">{live ? price(live[0]) : <span className="text-sm text-muted">Lists later</span>}</td>
                <td className={cx("r num", live && live[0] < live[1] ? "text-red" : "text-bone")}>{live ? pct(live[0] / live[1] - 1) : "—"}</td>
                <td className="r num">{inr(Math.round(worth(r)))}</td>
                <td className={cx("r num", p >= 0 ? "text-bone" : "text-red")}>{signed(Math.round(p))}<span className="block text-sm">{pct((px(r) / r.avg - 1) * Math.sign(r.qty))}</span></td>
              </tr>
            );
          })}
        </tbody>
        <tfoot><tr><td colSpan={5} className="label">Total</td><td className="r num">{inr(Math.round(total))}</td><td className={cx("r num", pl >= 0 ? "text-bone" : "text-red")}>{signed(Math.round(pl))}</td></tr></tfoot>
      </table>
    </>
  );
}

/** Open limit orders can fill while you watch: refresh the page now and then so fills show up. */
export function RefreshWhileOpen({ every = 15000 }: { every?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === "visible" && router.refresh(), every);
    return () => clearInterval(t);
  }, [router, every]);
  return null;
}
