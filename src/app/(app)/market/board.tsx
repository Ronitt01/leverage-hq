"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Empty, Input, Select, cx } from "@/components/ui";
import { pct, price, qty as fmtQty } from "@/lib/market/format";
import { useLive } from "./live";

type Inst = { id: number; code: string; name: string; sector: string; first_day: number };
const SORTS = { name: "A to Z", up: "Top gainers", down: "Top losers", value: "Most traded" } as const;

export function StockBoard({ instruments, held }: { instruments: Inst[]; held: number[] }) {
  const { live } = useLive();
  const [query, setQuery] = useState("");
  const [sector, setSector] = useState("");
  const [sort, setSort] = useState<keyof typeof SORTS>("name");
  const day = live?.now.day ?? 0;

  const trading = useMemo(() => instruments.filter((i) => live?.q[i.id]), [instruments, live]);
  const sectors = useMemo(() => [...new Set(trading.map((i) => i.sector))].sort(), [trading]);
  const rows = useMemo(() => {
    const s = query.trim().toLowerCase();
    const list = trading.filter((i) => (!sector || i.sector === sector) && (!s || i.code.toLowerCase().includes(s) || i.name.toLowerCase().includes(s)));
    const ch = (id: number) => { const q = live!.q[id]; return q[0] / q[1] - 1; };
    const val = (id: number) => { const q = live!.q[id]; return q[0] * q[4]; };
    return list.sort((a, b) =>
      sort === "up" ? ch(b.id) - ch(a.id) : sort === "down" ? ch(a.id) - ch(b.id) : sort === "value" ? val(b.id) - val(a.id) : a.code.localeCompare(b.code));
  }, [trading, query, sector, sort, live]);

  if (!trading.length) return <Empty title="No prices yet">Stocks appear here once the market has opened for the first time.</Empty>;

  return (
    <section aria-labelledby="board-h">
      <h2 id="board-h" className="sr-only">All stocks</h2>
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-[1fr_12rem_12rem]">
        <label className="sr-only" htmlFor="q">Search stocks</label>
        <Input name="q" type="search" className="col-span-2 sm:col-span-1" placeholder={`Search ${trading.length} stocks by name or code`} value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" />
        <label className="sr-only" htmlFor="sector">Sector</label>
        <Select name="sector" value={sector} onChange={(e) => setSector(e.target.value)}>
          <option value="">All sectors</option>
          {sectors.map((s) => <option key={s}>{s}</option>)}
        </Select>
        <label className="sr-only" htmlFor="sort">Sort</label>
        <Select name="sort" value={sort} onChange={(e) => setSort(e.target.value as keyof typeof SORTS)}>
          {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
      </div>

      {rows.length === 0 ? (
        <Empty title="No stocks match">Try another name, or pick All sectors.</Empty>
      ) : (
        <>
          {/* phones: two-line rows */}
          <ul className="divide-y divide-line border-y border-line md:hidden">
            {rows.map((i) => {
              const q = live!.q[i.id], ch = q[0] / q[1] - 1;
              return (
                <li key={i.id}>
                  <Link href={`/market/${i.code}`} className="flex items-center justify-between gap-4 py-3">
                    <span className="min-w-0">
                      <span className="flex items-center gap-2 font-display font-semibold">{i.code}{held.includes(i.id) && <Held />}{i.first_day === day && <New />}</span>
                      <span className="block truncate text-sm text-muted">{i.name}</span>
                    </span>
                    <span className="num shrink-0 text-right">
                      <span className="block">₹{price(q[0])}</span>
                      <span className={cx("text-sm", ch >= 0 ? "text-bone" : "text-red")}>{pct(ch)}</span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
          {/* desktop: full table */}
          <table className="data-table hidden md:table">
            <thead>
              <tr><th>Stock</th><th>Sector</th><th className="r">Price</th><th className="r">Change</th><th className="r">Day range</th><th className="r">Volume</th></tr>
            </thead>
            <tbody>
              {rows.map((i) => {
                const q = live!.q[i.id], ch = q[0] / q[1] - 1;
                return (
                  <tr key={i.id} className="hover:bg-raise">
                    <td>
                      <Link href={`/market/${i.code}`} className="group block">
                        <span className="flex items-center gap-2 font-display font-semibold group-hover:text-orange">{i.code}{held.includes(i.id) && <Held />}{i.first_day === day && <New />}</span>
                        <span className="text-sm text-muted">{i.name}</span>
                      </Link>
                    </td>
                    <td className="text-sm text-muted">{i.sector}</td>
                    <td className="r num">₹{price(q[0])}</td>
                    <td className={cx("r num", ch >= 0 ? "text-bone" : "text-red")}><span aria-hidden>{ch >= 0 ? "▲ " : "▼ "}</span>{pct(ch)}</td>
                    <td className="r num text-sm text-muted">{price(q[3])} – {price(q[2])}</td>
                    <td className="r num text-sm text-muted">{fmtQty(q[4])}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}

const Held = () => <span className="border border-gold px-1 text-[0.625rem] uppercase tracking-[0.08em] text-gold" title="You hold this">Held</span>;
const New = () => <span className="border border-orange px-1 text-[0.625rem] uppercase tracking-[0.08em] text-orange" title="Listed today">New</span>;
