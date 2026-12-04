"use client";
import { price, qty as fmtQty } from "@/lib/market/format";
import { useLive } from "../live";

export function DayStats({ id }: { id: number }) {
  const q = useLive().live?.q[id];
  if (!q) return null;
  const items: [string, string][] = [
    ["Previous close", `₹${price(q[1])}`],
    ["Day low", `₹${price(q[3])}`],
    ["Day high", `₹${price(q[2])}`],
    ["Volume", fmtQty(q[4])],
  ];
  return (
    <dl className="grid grid-cols-2 gap-px border border-line bg-line sm:grid-cols-4">
      {items.map(([k, v]) => (
        <div key={k} className="bg-night px-4 py-3">
          <dt className="label">{k}</dt>
          <dd className="num mt-1">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
