import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { CardGlobe } from "./card-globe";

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
          <span className="text-ember">×</span> {sub}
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
    variant === "secondary" && "chamfer chamfer-sm [--edge:var(--color-ember)] text-bone hover:[--edge:var(--color-bone)]",
    variant === "ghost" && "text-muted hover:text-bone",
    variant === "danger" && "chamfer chamfer-sm [--edge:var(--color-red-fill)] [--fill:var(--color-red-fill)] text-bone",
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
      <h2 id={id} className="text-2xl md:text-[1.75rem]">{children}</h2>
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

/** Empty state: Paddy waiting on the lever beside the message, so an empty section still looks finished
 *  and always says what to do next. Pass plate={null} for a text-only version in tight spaces. */
export function Empty({ title, children, action, plate = "/art/paddy-empty.webp" }: { title: string; children?: ReactNode; action?: ReactNode; plate?: string | null }) {
  return (
    <div className={cx("grid items-center gap-5 py-2", plate && "sm:grid-cols-[10.5rem_1fr] sm:gap-6")}>
      {plate && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={plate} alt="" width={168} height={112} className="hidden h-28 w-42 object-cover sm:block" />
      )}
      <div>
        <p className="font-display text-xl font-bold">{title}</p>
        {children && <p className="mt-1.5 max-w-md text-sm text-muted">{children}</p>}
        {action && <div className="mt-4 flex">{action}</div>}
      </div>
    </div>
  );
}

/** Skill League medal: an engraved coin, struck gold once earned, a line engraving until then.
 *  Art lives in /public/art/medal-<badge>.webp and medal-<badge>-open.webp (badge = research-master, ...). */
export function Medal({ badge, name, hint, earned, size = 104 }: { badge: string; name: string; hint?: string; earned?: boolean; size?: number }) {
  return (
    <figure className="m-0 flex w-30 flex-col items-center text-center">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/art/medal-${badge}${earned ? "" : "-open"}.webp`} alt="" width={size} height={size} style={{ width: size, height: size }} />
      <figcaption className="mt-3">
        <span className={cx("block text-sm", earned ? "font-bold" : "font-medium")}>{name}</span>
        <span className="mt-0.5 block text-xs text-muted">{hint ?? (earned ? "Struck" : "Not struck yet")}</span>
        <span className="sr-only">{earned ? " (earned)" : " (not earned yet)"}</span>
      </figcaption>
    </figure>
  );
}

/** Paddy on the lever: the Desk hero scene. A 3D render (scripts/paddy-3d) with the four flying coins as
 *  separate layers, so they launch once on load and then drift. Sits behind the week's call, right-aligned. */
const COINS = [
  { left: "89.21%", top: "4.72%", width: "5.57%" },
  { left: "82.57%", top: "11.94%", width: "4.86%" },
  { left: "87.93%", top: "17.64%", width: "5.57%" },
  { left: "81.79%", top: "26.94%", width: "7.57%" }
];
export function PaddyStage({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cx("pointer-events-none absolute inset-y-0 right-0 aspect-[1400/720]", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/art/paddy-desk.webp" alt="" className="absolute inset-0 h-full w-full" />
      {COINS.map((c, i) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={i} src={`/art/paddy-coin${i}.webp`} alt="" className="paddy-coin absolute" style={{ ...c, animationDelay: `${0.12 * i}s, ${1.1 + 0.12 * i}s` }} />
      ))}
    </div>
  );
}

/** The member card's picture: give Paddy a lever long enough and he moves the world. He jumps on the long end and flings the Earth into the air; it falls back, slams the lever and flings him. The Earth turns all the while. Loops every 10 s. Reduced motion shows the still: the world in the air. */
export function CardScene({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cx("pointer-events-none absolute inset-0 overflow-hidden", className)}>
      {/* eslint-disable @next/next/no-img-element */}
      <img src="/art/paddy-card.webp" alt="" className="card-still" />
      <div className="card-scene">
        <img src="/art/paddy-card-stage.webp" alt="" className="absolute inset-0 h-full w-full" />
        <div className="card-rig">
          <img src="/art/paddy-card-lever.webp" alt="" className="card-lever" />
          <div className="card-up card-up-earth">
            <div className="card-earth"><img src="/art/paddy-card-earth.webp" alt="" /><CardGlobe /></div>
          </div>
          <div className="card-up card-up-paddy">
            <div className="card-paddy"><img src="/art/paddy-card-paddy.webp" alt="" /><img src="/art/paddy-card-paddy-up.webp" alt="" /></div>
          </div>
        </div>
      </div>
      {/* eslint-enable @next/next/no-img-element */}
      <div className="card-beam" />
    </div>
  );
}

/** Split-flap numerals, like a departures board: for one standing number per screen (your position, your rank). */
export function Flap({ value, className }: { value: string | number; className?: string }) {
  const text = String(value);
  return (
    <span className={cx("num inline-flex gap-[0.06em] font-bold", className)} aria-label={text}>
      {[...text].map((ch, i) => (
        <span key={i} aria-hidden className="flap">{ch}</span>
      ))}
    </span>
  );
}

/** Ticker tape of the day's biggest moves. Scrolls slowly; stops on hover and for reduced motion. */
export function Tape({ items }: { items: { code: string; change: number }[] }) {
  const row = items.map((it) => (
    <span key={it.code} className="whitespace-nowrap">
      {it.code} <span className={it.change >= 0 ? "text-bone" : "text-red"}>{it.change >= 0 ? "▲" : "▼"} {Math.abs(it.change).toFixed(2)}%</span>
    </span>
  ));
  return (
    <div className="tape" role="marquee" aria-label="Biggest moves on the floor today">
      <div className="tape-track">{row}{row}</div>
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
