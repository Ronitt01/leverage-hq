import { cx } from "@/components/ui";

// A made-up company's mark: its initial on a tile, with an accent placed by its code so marks tell apart at a glance.
const ACCENT = [
  "right-0 top-0 size-2.5",
  "inset-x-0 bottom-0 h-1",
  "inset-y-0 left-0 w-1",
  "bottom-1 right-1 size-1.5 rounded-full",
];

export function CompanyMark({ code, name, size = "md" }: { code: string; name: string; size?: "md" | "lg" }) {
  const h = [...code].reduce((s, ch) => s * 31 + ch.charCodeAt(0), 7) >>> 0;
  return (
    <span aria-hidden className={cx("relative grid shrink-0 place-items-center overflow-hidden border border-line bg-raise font-display font-bold text-bone", size === "lg" ? "size-14 text-2xl" : "size-9 text-base")}>
      {name[0]}
      <span className={cx("absolute", ACCENT[h % ACCENT.length], (h >> 3) % 2 ? "bg-orange" : "bg-gold")} />
    </span>
  );
}
