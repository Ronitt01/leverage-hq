"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "@/components/ui";

/** Futures & options header: the chain to trade from, and your open positions. */
export function FoNav({ count }: { count: number }) {
  const path = usePathname();
  const tabs = [
    { href: "/market/fo", label: "Option chain" },
    { href: "/market/fo/positions", label: "Your positions", count },
  ];
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
      <h1 className="text-2xl md:text-3xl">Futures &amp; options</h1>
      <nav aria-label="Futures and options" className="flex gap-6 font-display text-[0.8125rem] font-semibold uppercase tracking-[0.08em]">
        {tabs.map((t) => {
          const on = path === t.href;
          return (
            <Link key={t.href} href={t.href} aria-current={on ? "page" : undefined}
              className={cx("inline-flex min-h-11 items-center gap-2 border-b-2 transition-colors duration-150", on ? "border-orange text-bone" : "border-transparent text-muted hover:text-bone")}>
              {t.label}
              {t.count ? <span className="num bg-raise px-1.5 text-xs text-bone">{t.count}</span> : null}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
