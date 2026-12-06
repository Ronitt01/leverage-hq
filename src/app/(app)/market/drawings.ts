import type { IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesPrimitive, SeriesAttachedParameter, Time, UTCTimestamp } from "lightweight-charts";

/** A point on the chart: bar time (chart seconds) and price (paise), so a drawing stays put through zoom and scroll. */
export type Anchor = { t: number; p: number };
export type Tool = "trend" | "ray" | "hline" | "vline" | "rect" | "fib" | "measure";
export type Drawing = { kind: Tool; a: Anchor; b: Anchor };

export const TOOLS: { id: Tool; label: string; clicks: 1 | 2; hint: string }[] = [
  { id: "trend", label: "Trendline", clicks: 2, hint: "Line between two points" },
  { id: "ray", label: "Ray", clicks: 2, hint: "Starts at one point, runs on through the next" },
  { id: "hline", label: "Horizontal line", clicks: 1, hint: "Support or resistance at one price" },
  { id: "vline", label: "Vertical line", clicks: 1, hint: "Marks one moment" },
  { id: "rect", label: "Rectangle", clicks: 2, hint: "A price range over a stretch of time" },
  { id: "fib", label: "Fib retracement", clicks: 2, hint: "From the start of a move to its end" },
  { id: "measure", label: "Measure", clicks: 2, hint: "Change in price, percent and bars" },
];

export const FIB = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
/** Retracement prices: 0 at the end of the move (b), 1 back at its start (a). */
export const fibLevels = (a: number, b: number) => FIB.map((r) => ({ r, p: b + (a - b) * r }));

/** Where a ray from (x1,y1) through (x2,y2) leaves a box `w` wide. */
export function rayEnd(x1: number, y1: number, x2: number, y2: number, w: number) {
  if (x2 === x1) return { x: x2, y: y2 };
  const x = x2 > x1 ? w : 0;
  return { x, y: y1 + ((y2 - y1) * (x - x1)) / (x2 - x1) };
}

/** Saved drawings, including the first version's bare [a, b] trendlines. */
export function parseDrawings(raw: string): Drawing[] {
  try {
    const list = JSON.parse(raw) as unknown[];
    return list.flatMap((d) => (Array.isArray(d) ? [{ kind: "trend" as const, a: d[0], b: d[1] }] : d && typeof d === "object" && "kind" in d ? [d as Drawing] : []));
  } catch { return []; }
}

export type Palette = { line: string; draft: string; up: string; down: string; text: string; bg: string; font: string };
type Pt = { x: number; y: number };
type Shape = { d: Drawing; draft: boolean; a: Pt; b: Pt; bars: number | null };

/** Draws every saved drawing (and the one being placed) on the price pane. Ends off the loaded bars are skipped. */
export class Drawings implements ISeriesPrimitive<Time> {
  private list: Drawing[] = [];
  private draft: Drawing | null = null;
  private shapes: Shape[] = [];
  private p: SeriesAttachedParameter<Time> | null = null;

  private c: Palette;
  private money: (paise: number) => string;
  constructor(c: Palette, money: (paise: number) => string) { this.c = c; this.money = money; }

  attached(p: SeriesAttachedParameter<Time>) { this.p = p; }
  detached() { this.p = null; }

  set(list: Drawing[], draft: Drawing | null) {
    this.list = list;
    this.draft = draft;
    this.p?.requestUpdate();
  }

  updateAllViews() {
    const p = this.p;
    this.shapes = [];
    if (!p) return;
    const ts = p.chart.timeScale();
    for (const [d, draft] of [...this.list.map((d) => [d, false] as const), ...(this.draft ? [[this.draft, true] as const] : [])]) {
      // a horizontal line only needs a price and a vertical one only a time
      const x = (a: Anchor) => (d.kind === "hline" ? 0 : ts.timeToCoordinate(a.t as UTCTimestamp));
      const y = (a: Anchor) => (d.kind === "vline" ? 0 : p.series.priceToCoordinate(a.p));
      const [ax, ay, bx, by] = [x(d.a), y(d.a), x(d.b), y(d.b)];
      if (ax == null || ay == null || bx == null || by == null) continue;
      const ia = ts.timeToIndex(d.a.t as UTCTimestamp), ib = ts.timeToIndex(d.b.t as UTCTimestamp);
      this.shapes.push({ d, draft, a: { x: ax, y: ay }, b: { x: bx, y: by }, bars: ia != null && ib != null ? ib - ia : null });
    }
  }

  paneViews(): IPrimitivePaneView[] {
    const renderer: IPrimitivePaneRenderer = {
      draw: (target) => target.useBitmapCoordinateSpace(({ context: g, horizontalPixelRatio: h, verticalPixelRatio: v, mediaSize }) => {
        const W = mediaSize.width, H = mediaSize.height;
        const line = (x1: number, y1: number, x2: number, y2: number) => { g.beginPath(); g.moveTo(x1 * h, y1 * v); g.lineTo(x2 * h, y2 * v); g.stroke(); };
        const dot = (q: Pt) => { g.beginPath(); g.arc(q.x * h, q.y * v, 3 * h, 0, Math.PI * 2); g.fill(); };
        const text = (s: string, x: number, y: number, align: CanvasTextAlign = "left", color = this.c.text) => {
          g.font = `${11 * v}px ${this.c.font}`;
          const w = g.measureText(s).width / h;
          // kept inside the pane so a drawing near the edge still shows its whole label
          const left = Math.max(4, Math.min(W - 4 - w, align === "left" ? x : align === "right" ? x - w : x - w / 2));
          // a plate behind the words so they read over candles
          g.globalAlpha = 0.8; g.fillStyle = this.c.bg; g.fillRect((left - 2) * h, (y - 13) * v, (w + 4) * h, 14 * v); g.globalAlpha = 1;
          g.textAlign = "left";
          g.textBaseline = "bottom";
          g.fillStyle = color;
          g.fillText(s, left * h, y * v);
        };
        for (const { d, draft, a, b, bars } of this.shapes) {
          const color = draft ? this.c.draft : this.c.line;
          g.strokeStyle = g.fillStyle = color;
          g.lineWidth = Math.max(1, Math.round(1.5 * h));
          g.setLineDash(draft ? [6 * h, 4 * h] : []);
          const [l, r, t, btm] = [Math.min(a.x, b.x), Math.max(a.x, b.x), Math.min(a.y, b.y), Math.max(a.y, b.y)];
          switch (d.kind) {
            case "trend": line(a.x, a.y, b.x, b.y); dot(a); dot(b); break;
            case "ray": { const e = rayEnd(a.x, a.y, b.x, b.y, W); line(a.x, a.y, e.x, e.y); dot(a); dot(b); break; }
            case "hline": line(0, a.y, W, a.y); text(this.money(d.a.p), W - 6, a.y - 3, "right", color); break;
            case "vline": line(a.x, 0, a.x, H); break;
            case "rect":
              g.globalAlpha = 0.12; g.fillRect(l * h, t * v, (r - l) * h, (btm - t) * v); g.globalAlpha = 1;
              g.strokeRect(l * h, t * v, (r - l) * h, (btm - t) * v);
              break;
            case "fib":
              line(a.x, a.y, b.x, b.y);
              for (const f of fibLevels(d.a.p, d.b.p)) {
                const fy = this.p?.series.priceToCoordinate(f.p);
                if (fy == null) continue;
                g.globalAlpha = f.r === 0 || f.r === 1 ? 1 : 0.7;
                line(l, fy, r, fy);
                g.globalAlpha = 1;
                text(`${f.r} · ${this.money(f.p)}`, l + 4, fy - 2, "left", color);
              }
              break;
            case "measure": {
              const up = d.b.p >= d.a.p, tone = draft ? this.c.draft : up ? this.c.up : this.c.down;
              g.fillStyle = tone;
              g.globalAlpha = 0.14; g.fillRect(l * h, t * v, (r - l) * h, (btm - t) * v); g.globalAlpha = 1;
              g.strokeStyle = tone;
              line(a.x, a.y, b.x, b.y);
              const chg = d.b.p - d.a.p, pc = d.a.p ? (chg / d.a.p) * 100 : 0;
              const label = `${chg >= 0 ? "+" : "−"}${this.money(Math.abs(chg))} (${pc >= 0 ? "+" : "−"}${Math.abs(pc).toFixed(2)}%)${bars != null ? ` · ${Math.abs(bars)} bars` : ""}`;
              text(label, (l + r) / 2, (up ? t : btm + 16) - 4, "center", this.c.text);
              break;
            }
          }
        }
        g.setLineDash([]);
        g.globalAlpha = 1;
      }),
    };
    return [{ renderer: () => renderer }];
  }
}
