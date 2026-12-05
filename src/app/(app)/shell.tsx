"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Logo, cx } from "@/components/ui";
import { signOut } from "@/app/login/actions";

const NAV = [
  { href: "/", label: "The Desk" },
  { href: "/community", label: "Community" },
  { href: "/knowledge", label: "Knowledge Hub" },
  { href: "/league", label: "Skill League" },
  { href: "/projects", label: "Projects" },
  { href: "/events", label: "Events" },
  { href: "/news", label: "News & Calendar" },
  { href: "/market", label: "Market" },
  { href: "/fun", label: "Fun Floor" },
  { href: "/guide", label: "Member guide" },
];
// phones: the five most used places as a bottom bar; everything else sits behind More
const BAR = [
  { href: "/", label: "Desk" },
  { href: "/league", label: "League" },
  { href: "/market", label: "Market" },
  { href: "/knowledge", label: "Hub" },
];

/** The member card in miniature: a chamfered tile with the fulcrum. */
const CardMark = ({ small }: { small?: boolean }) => (
  <span aria-hidden className={cx("chamfer chamfer-sm flex shrink-0 items-center justify-center [--edge:var(--color-raise)] [--fill:var(--color-raise)]", small ? "h-10 w-7" : "h-[50px] w-9")}>
    <span className="h-2 w-3 bg-orange [clip-path:polygon(50%_0,100%_100%,0_100%)]" />
  </span>
);

export function Shell({ me, unread, showAdmin, children }: { me: { id: string; name: string; role: string }; unread: number; showAdmin: boolean; children: ReactNode }) {
  const path = usePathname();
  // the menu remembers the path it was opened on, so navigating closes it without an effect
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === path;
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  const items = showAdmin ? [...NAV, { href: "/admin", label: "Admin" }] : NAV;
  const inBar = BAR.some((b) => active(b.href));

  const nav = (
    <nav aria-label="Main" className="flex flex-col gap-1">
      {items.map((i) => (
        <Link
          key={i.href}
          href={i.href}
          aria-current={active(i.href) ? "page" : undefined}
          className={cx(
            "border-l-2 py-2 font-display text-[0.8125rem] font-semibold uppercase tracking-[0.08em] transition-colors duration-150",
            active(i.href) ? "border-orange pl-3 text-bone" : "border-transparent pl-3 text-muted hover:text-bone",
          )}
        >
          {i.label}
        </Link>
      ))}
    </nav>
  );

  const foot = (
    <div className="flex flex-col gap-3">
      <Link href="/profile" aria-current={active("/profile") ? "page" : undefined} className="flex items-center gap-3 text-bone">
        <CardMark />
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-[0.9375rem] font-bold">{me.name}</span>
          <span className="label text-[0.6875rem]">{me.role} · Your card</span>
        </span>
      </Link>
      <div className="flex items-center gap-4 text-sm">
        <Link href="/notifications" aria-current={active("/notifications") ? "page" : undefined} className={cx("inline-flex min-h-9 items-center gap-2 hover:text-bone", active("/notifications") ? "text-bone" : "text-muted")}>
          Notifications
          {unread > 0 && <span className="num bg-orange px-1.5 text-xs font-semibold text-ink" aria-label={`${unread} unread`}>{unread}</span>}
        </Link>
        <form action={signOut}>
          <button className="min-h-9 text-muted hover:text-bone">Sign out</button>
        </form>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[15rem_1fr]">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:bg-orange focus:px-3 focus:py-2 focus:text-ink">Skip to content</a>

      {/* desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh flex-col justify-between gap-10 overflow-y-auto border-r border-line py-8 pl-7 pr-4 md:flex">
        <div className="flex flex-col gap-10">
          <Link href="/" aria-label="Leverage HQ home"><Logo /></Link>
          {nav}
        </div>
        {foot}
      </aside>

      {/* phone top bar: the mark and your card */}
      <header className="sticky top-0 z-40 flex items-center justify-between border-b border-line bg-night px-5 py-3 md:hidden">
        <Link href="/" aria-label="Leverage HQ home"><Logo sub="" /></Link>
        <Link href="/profile" aria-label="Your card" className="flex min-h-11 items-center"><CardMark small /></Link>
      </header>

      {/* phone bottom bar */}
      <nav aria-label="Sections" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-line bg-night pb-[env(safe-area-inset-bottom)] text-center font-display text-[0.6875rem] font-semibold uppercase tracking-[0.08em] md:hidden">
        {BAR.map((b) => (
          <Link key={b.href} href={b.href} aria-current={active(b.href) && !open ? "page" : undefined}
            className={cx("-mt-px border-t-2 pt-3.5 pb-5", active(b.href) && !open ? "border-orange text-bone" : "border-transparent text-muted")}>
            {b.label}
          </Link>
        ))}
        <button onClick={() => setOpenOn(open ? null : path)} aria-expanded={open} aria-controls="more-nav"
          className={cx("-mt-px border-t-2 pt-3.5 pb-5 uppercase tracking-[0.08em]", open || !inBar ? "border-orange text-bone" : "border-transparent text-muted")}>
          {open ? "Close" : "More"}{unread > 0 && !open && <span className="num ml-1 bg-orange px-1 text-ink">{unread}</span>}
        </button>
      </nav>
      {open && (
        <div id="more-nav" className="fixed inset-x-0 top-[65px] bottom-[61px] z-30 flex flex-col justify-between gap-8 overflow-y-auto bg-night px-5 py-6 md:hidden">
          {nav}
          {foot}
        </div>
      )}

      <main id="main" className="min-w-0 px-5 pt-7 pb-28 md:px-10 md:pt-10 md:pb-16 lg:px-16">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  );
}
