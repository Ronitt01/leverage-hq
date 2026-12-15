"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { cx } from "@/components/ui";
import { simTime, type MarketNow } from "@/lib/market/clock";
import { indexLevel, pct } from "@/lib/market/format";
import { GAMES_OPEN } from "@/lib/market/games-pure";

export type Quote = [last: number, prevClose: number, high: number, low: number, volume: number];
// left: ms until nextChange, measured on the server so SSR and hydration agree and client clock skew doesn't matter
type Live = { now: MarketNow; left: number | null; index: { value: number; prev: number } | null; q: Record<number, Quote> };

const Ctx = createContext<{ live: Live | null; failed: boolean }>({ live: null, failed: false });
export const useLive = () => useContext(Ctx);

/** One poll for the whole market area: every 2 s while the tab is visible and the market is moving. */
export function MarketProvider({ initial, children }: { initial: Live | null; children: ReactNode }) {
  const [live, setLive] = useState<Live | null>(initial);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let stop = false, timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (document.visibilityState === "visible") {
        try {
          const r = await fetch("/api/market/quotes", { cache: "no-store" });
          if (!r.ok) throw new Error(String(r.status));
          const next = (await r.json()) as Live;
          if (!stop) { setLive(next); setFailed(false); }
        } catch {
          if (!stop) setFailed(true);
        }
      }
      if (!stop) timer = setTimeout(tick, 2000);
    };
    timer = setTimeout(tick, 2000);
    return () => { stop = true; clearTimeout(timer); };
  }, []);
  return <Ctx.Provider value={{ live, failed }}>{children}</Ctx.Provider>;
}

const STATUS: Record<MarketNow["status"], string> = {
  unstarted: "Not started", pre: "Opens soon", open: "Open", closed: "Closed", paused: "Paused", ended: "Finished",
};

function until(left: number | null) {
  if (left == null) return "";
  const m = Math.max(0, Math.round(left / 60000));
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
}

export function MarketBar() {
  const { live, failed } = useLive();
  const path = usePathname();
  const tabsRef = useRef<HTMLElement>(null);
  // on phones the later tabs sit off-screen: bring the current one into view
  useEffect(() => { tabsRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [path]);
  const now = live?.now;
  const idx = live?.index;
  const tabs = [{ href: "/market", label: "Stocks" }, { href: "/market/ipo", label: "IPOs" }, { href: "/market/fo", label: "F&O" }, { href: "/market/portfolio", label: "Portfolio" }, { href: "/market/leaderboard", label: "The board" }, { href: "/market/floor", label: "Floor" }, { href: "/market/theses", label: "Theses" }, { href: "/market/funds", label: "Funds" }, { href: "/market/bots", label: "Bot league" }, { href: "/market/tips", label: "Insider tips" }, { href: "/market/history", label: "History" }, { href: "/market/takeovers", label: "Takeovers", soon: true }, { href: "/market/deals", label: "Deal room", soon: true }, { href: "/market/tycoon", label: "Tycoon", soon: true }];
  return (
    <div className="mb-10 border-b border-line">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4 pb-4">
        <div>
          <p className="label">The floor · Market replay</p>
          <p className="mt-2 flex items-baseline gap-3 font-display text-3xl font-bold md:text-[2.5rem] md:leading-none">
            <span>{now && now.day >= 1 ? `Day ${now.day}` : "Day —"}</span>
            {now?.status === "open" && <><span aria-hidden className="text-muted">·</span><span className="num">{simTime(now.minute)}</span></>}
          </p>
        </div>
        <dl className="flex flex-wrap gap-x-8 gap-y-2">
          <div>
            <dt className="label">Market</dt>
            <dd className="flex items-center gap-2">
              <span aria-hidden className={cx("size-2 rounded-full", now?.status === "open" ? "bg-orange motion-safe:animate-pulse" : "bg-muted")} />
              {now ? STATUS[now.status] : "…"}
              {now?.nextChange && now.status !== "open" && <span className="text-sm text-muted">· opens in {until(live?.left ?? null)}</span>}
              {now?.status === "open" && now.nextChange && <span className="text-sm text-muted">· closing bell in {until(live?.left ?? null)}</span>}
            </dd>
          </div>
          <div>
            <dt className="label">Leverage 100</dt>
            <dd className="num">
              {idx ? (
                <>
                  {indexLevel(idx.value)}{" "}
                  <span className={idx.value >= idx.prev ? "text-bone" : "text-red"}>
                    <span aria-hidden>{idx.value >= idx.prev ? "▲" : "▼"}</span> {pct(idx.value / idx.prev - 1)}
                  </span>
                </>
              ) : "—"}
            </dd>
          </div>
        </dl>
      </div>
      {failed && <p role="status" className="pb-3 text-sm text-red">Live prices paused: can’t reach the server. Retrying…</p>}
      <nav ref={tabsRef} aria-label="Market sections" className="flex gap-1 overflow-x-auto overflow-y-hidden [scrollbar-width:none]">
        {tabs.map((t) => {
          const on = t.href === "/market" ? path === "/market" || /^\/market\/(?!(portfolio|leaderboard|floor|theses|funds|bots|tips|history|ipo|fo|takeovers|deals|tycoon)(\/|$))/.test(path) : path === t.href || path.startsWith(`${t.href}/`);
          return (
            <Link key={t.href} href={t.href} aria-current={on ? "page" : undefined}
              className={cx("-mb-px shrink-0 border-b-2 px-2 py-2.5 font-display text-[13px] font-semibold uppercase tracking-[0.04em] sm:px-3 sm:text-sm sm:tracking-[0.08em]", on ? "border-orange text-bone" : "border-transparent text-muted hover:text-bone")}>
              {t.label}{"soon" in t && !GAMES_OPEN && <span className="ml-1.5 text-[10px] text-muted">Soon</span>}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

/** Live price + change for one stock, falling back to the server-rendered value. */
export function LivePrice({ id, fallback, size = "md" }: { id: number; fallback?: Quote; size?: "md" | "lg" }) {
  const q = useLive().live?.q[id] ?? fallback;
  if (!q) return <span className="text-muted">Not trading yet</span>;
  const ch = q[0] / q[1] - 1;
  return (
    <span className={cx("num flex items-baseline gap-3", size === "lg" && "text-3xl font-bold md:text-4xl")}>
      <span>₹{(q[0] / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
      <span className={cx(size === "lg" ? "text-lg font-semibold" : "text-sm", ch >= 0 ? "text-bone" : "text-red")}>
        <span aria-hidden>{ch >= 0 ? "▲" : "▼"}</span> {pct(ch)}
      </span>
    </span>
  );
}
