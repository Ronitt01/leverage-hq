"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Button, cx } from "@/components/ui";

const TABS = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/members", label: "Members" },
  { href: "/admin/groups", label: "Groups" },
  { href: "/admin/usage", label: "Usage" },
  { href: "/admin/settings", label: "Settings" },
  { href: "/admin/audit", label: "Audit log" },
];

export function AdminNav() {
  const path = usePathname();
  return (
    <nav aria-label="Admin sections" className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-line">
      {TABS.map((t) => {
        const on = t.href === "/admin" ? path === "/admin" : path.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={on ? "page" : undefined}
            className={cx("-mb-px shrink-0 border-b-2 px-3 py-2.5 font-display text-sm font-semibold uppercase tracking-[0.08em]", on ? "border-orange text-orange" : "border-transparent text-muted hover:text-bone")}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Password input with a generator, so admins don't invent weak passwords. */
export function PasswordInput({ name = "password", required = true }: { name?: string; required?: boolean }) {
  const [value, setValue] = useState("");
  const generate = () => {
    const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
    const bytes = crypto.getRandomValues(new Uint32Array(14));
    setValue(Array.from(bytes, (b) => chars[b % chars.length]).join(""));
  };
  return (
    <div className="flex gap-2">
      <input id={name} name={name} type="text" className="field num" value={value} onChange={(e) => setValue(e.target.value)} minLength={8} required={required} autoComplete="new-password" spellCheck={false} />
      <Button type="button" variant="secondary" small onClick={generate} className="shrink-0">Generate</Button>
    </div>
  );
}
