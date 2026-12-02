import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

/** LEVERAGE mark: orange bar tilted −4°, balanced on a fulcrum triangle; the sub-name sits below. */
export function Logo({ sub = "HQ", size = "md" }: { sub?: string; size?: "md" | "lg" }) {
  const lg = size === "lg";
  return (
    <span className="inline-flex flex-col items-start select-none" aria-label={`Leverage ${sub}`}>
      <span className="relative inline-block">
        <span
          className={cx(
            "block bg-orange font-display font-bold uppercase text-bone",
            lg ? "px-6 py-2 text-3xl tracking-[0.3em]" : "px-3 py-1 text-base tracking-[0.28em]",
          )}
          style={{ transform: "rotate(-4deg)" }}
          aria-hidden
        >
          Leverage
        </span>
        {/* fulcrum: Bone on screens so it stays visible on Night */}
        <span
          aria-hidden
          className={cx("absolute left-1/2 -translate-x-1/2 bg-bone", lg ? "-bottom-4 h-3 w-5" : "-bottom-2.5 h-2 w-3")}
          style={{ clipPath: "polygon(50% 0, 100% 100%, 0 100%)" }}
        />
      </span>
      {sub && (
        <span aria-hidden className={cx("label text-bone", lg ? "mt-6 text-sm" : "mt-4")}>
          <span className="text-red">×</span> {sub}
        </span>
      )}
    </span>
  );
}

type BtnVariant = "primary" | "secondary" | "ghost" | "danger";
const btn = (variant: BtnVariant, small?: boolean) =>
  cx(
    "inline-flex items-center justify-center gap-2 font-display font-semibold uppercase tracking-[0.08em] transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50",
    small ? "min-h-9 px-3 text-xs" : "min-h-11 px-5 text-sm",
    variant === "primary" && "chamfer chamfer-sm [--edge:var(--color-orange)] [--fill:var(--color-orange)] text-ink hover:[--fill:var(--color-bone)] hover:[--edge:var(--color-bone)]",
    variant === "secondary" && "chamfer chamfer-sm text-bone hover:[--edge:var(--color-bone)]",
    variant === "ghost" && "text-muted hover:text-bone",
    variant === "danger" && "chamfer chamfer-sm [--edge:var(--color-red)] [--fill:var(--color-red)] text-bone",
  );

export function Button({ variant = "primary", small, className, ...p }: ComponentProps<"button"> & { variant?: BtnVariant; small?: boolean }) {
  return <button className={cx(btn(variant, small), className)} {...p} />;
}

export function ButtonLink({ variant = "primary", small, className, ...p }: ComponentProps<typeof Link> & { variant?: BtnVariant; small?: boolean }) {
  return <Link className={cx(btn(variant, small), className)} {...p} />;
}

export function Field({ label, name, hint, error, className, children }: { label: string; name: string; hint?: string; error?: string; className?: string; children: ReactNode }) {
  return (
    <div className={cx("flex flex-col gap-1.5", className)}>
      <label htmlFor={name} className="label">{label}</label>
      {children}
      {hint && !error && <p id={`${name}-hint`} className="text-sm text-muted">{hint}</p>}
      {error && <p id={`${name}-error`} className="text-sm text-bone"><span className="text-red" aria-hidden>▲ </span>{error}</p>}
    </div>
  );
}

export const Input = ({ className, ...p }: ComponentProps<"input">) => <input id={p.name} className={cx("field", className)} {...p} />;
export const Textarea = ({ className, ...p }: ComponentProps<"textarea">) => <textarea id={p.name} rows={4} className={cx("field resize-y", className)} {...p} />;
export function Select({ className, children, ...p }: ComponentProps<"select">) {
  return (
    <span className="relative block">
      <select id={p.name} className={cx("field", className)} {...p}>{children}</select>
      <span aria-hidden className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted">▼</span>
    </span>
  );
}

export function Panel({ className, children, as: As = "section", ...p }: { className?: string; children: ReactNode; as?: "section" | "div" | "article" | "li" } & Record<string, unknown>) {
  return <As className={cx("chamfer p-5 md:p-6", className)} {...p}>{children}</As>;
}

/** Section heading with the orange rule above it. */
export function SectionTitle({ children, action, id }: { children: ReactNode; action?: ReactNode; id?: string }) {
  return (
    <div className="rule-top mb-4 flex items-baseline justify-between gap-4">
      <h2 id={id} className="text-xl">{children}</h2>
      {action}
    </div>
  );
}

export function PageHeader({ eyebrow, title, children }: { eyebrow?: string; title: string; children?: ReactNode }) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        {eyebrow && <p className="label mb-2">{eyebrow}</p>}
        <h1 className="text-3xl md:text-[2.5rem]">{title}</h1>
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </header>
  );
}

export function Tag({ children, tone = "default" }: { children: ReactNode; tone?: "default" | "orange" | "gold" | "red" }) {
  return (
    <span
      className={cx(
        "inline-flex items-center border px-2 py-0.5 font-display text-[0.6875rem] font-semibold uppercase tracking-[0.08em]",
        tone === "default" && "border-line text-muted",
        tone === "orange" && "border-orange text-orange",
        tone === "gold" && "border-gold text-gold",
        tone === "red" && "border-red text-bone",
      )}
    >
      {children}
    </span>
  );
}

export function Notice({ tone, children }: { tone: "error" | "success" | "info"; children: ReactNode }) {
  return (
    <div role={tone === "error" ? "alert" : "status"} className={cx("flex gap-3 border-l-2 bg-raise px-4 py-3 text-sm", tone === "error" ? "border-red" : tone === "success" ? "border-gold" : "border-orange")}>
      <span className="label shrink-0 text-bone">{tone === "error" ? "Error" : tone === "success" ? "Done" : "Note"}</span>
      <span>{children}</span>
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="border border-dashed border-line px-6 py-10 text-center">
      <p className="font-display text-lg font-semibold">{title}</p>
      {children && <p className="mx-auto mt-2 max-w-md text-sm text-muted">{children}</p>}
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}

/** Loading placeholder blocks (no shimmer animation; static is calmer). */
export function Skeleton({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div className={cx("flex flex-col gap-3", className)} aria-busy="true" aria-label="Loading">
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="h-4 bg-raise" style={{ width: `${90 - i * 12}%` }} />
      ))}
    </div>
  );
}

/** Up/down change with symbol + colour, so meaning never relies on colour alone. */
export function Delta({ value, suffix = "" }: { value: number; suffix?: string }) {
  const up = value >= 0;
  return (
    <span className={cx("num", up ? "text-bone" : "text-red")}>
      <span aria-hidden>{up ? "▲" : "▼"}</span> {up ? "+" : "−"}{Math.abs(value).toFixed(2)}{suffix}
      <span className="sr-only">{up ? " up" : " down"}</span>
    </span>
  );
}

export const Avatar = ({ name }: { name: string }) => (
  <span aria-hidden className="inline-flex size-9 shrink-0 items-center justify-center border border-line font-display text-sm font-semibold uppercase text-bone">
    {name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("")}
  </span>
);

export { cx };
