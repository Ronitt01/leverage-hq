"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Logo, cx } from "@/components/ui";
import { signOut } from "@/app/login/actions";

const NAV = [
  { href: "/", label: "Dashboard" },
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

export function Shell({ me, unread, showAdmin, children }: { me: { id: string; name: string; role: string }; unread: number; showAdmin: boolean; children: ReactNode }) {
  const path = usePathname();
  // the menu remembers the path it was opened on, so navigating closes it without an effect
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === path;
  const setOpen = (fn: (o: boolean) => boolean) => setOpenOn(fn(open) ? path : null);
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  const items = showAdmin ? [...NAV, { href: "/admin", label: "Admin" }] : NAV;

  const nav = (
    <nav aria-label="Main" className="flex flex-col">
      {items.map((i) => (
        <Link
          key={i.href}
          href={i.href}
          aria-current={active(i.href) ? "page" : undefined}
          className={cx(
            "border-l-2 px-4 py-2.5 font-display text-sm font-semibold uppercase tracking-[0.08em] transition-colors duration-150",
            active(i.href) ? "border-orange text-orange" : "border-transparent text-muted hover:text-bone",
          )}
        >
          {i.label}
        </Link>
      ))}
    </nav>
  );

  const foot = (
    <div className="flex flex-col gap-1 border-t border-line pt-4">
      <Link href="/notifications" aria-current={active("/notifications") ? "page" : undefined} className={cx("flex items-center justify-between px-4 py-2 text-sm hover:text-bone", active("/notifications") ? "text-orange" : "text-muted")}>
        Notifications
        {unread > 0 && <span className="num bg-orange px-1.5 text-xs font-semibold text-ink" aria-label={`${unread} unread`}>{unread}</span>}
      </Link>
      <Link href="/profile" className={cx("px-4 py-2 hover:text-bone", active("/profile") ? "text-orange" : "text-muted")}>
        <span className="block text-sm text-bone">{me.name}</span>
        <span className="label">{me.role}</span>
      </Link>
      <form action={signOut}>
        <button className="px-4 py-2 text-sm text-muted hover:text-bone">Sign out</button>
      </form>
    </div>
  );

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[15rem_1fr]">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:bg-orange focus:px-3 focus:py-2 focus:text-ink">Skip to content</a>

      {/* desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh flex-col justify-between overflow-y-auto border-r border-line py-6 md:flex">
        <div className="flex flex-col gap-10">
          <Link href="/" className="px-5" aria-label="Leverage HQ home"><Logo /></Link>
          {nav}
        </div>
        {foot}
      </aside>

      {/* mobile top bar */}
      <header className="sticky top-0 z-40 flex items-center justify-between border-b border-line bg-night px-4 py-3 md:hidden">
        <Link href="/" aria-label="Leverage HQ home"><Logo sub="" /></Link>
        <button
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls="mobile-nav"
          className="label min-h-11 px-2 text-bone"
        >
          {open ? "Close" : "Menu"}{unread > 0 && !open && <span className="num ml-2 bg-orange px-1.5 text-ink">{unread}</span>}
        </button>
      </header>
      {open && (
        <div id="mobile-nav" className="fixed inset-x-0 bottom-0 top-[61px] z-30 flex flex-col justify-between overflow-y-auto bg-night py-4 md:hidden">
          {nav}
          {foot}
        </div>
      )}

      <main id="main" className="min-w-0 px-4 py-8 md:px-10 md:py-10">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  );
}
