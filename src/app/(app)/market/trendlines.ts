import type { IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesPrimitive, SeriesAttachedParameter, Time, UTCTimestamp } from "lightweight-charts";

/** A point on the chart: bar time (chart seconds) and price (paise), so a line stays put through zoom and scroll. */
export type Anchor = { t: number; p: number };
export type Line = [Anchor, Anchor];

type Seg = { x1: number; y1: number; x2: number; y2: number; draft: boolean };

/** Draws trendlines on the price pane. Lines whose ends aren't on the loaded bars (another range) are skipped. */
export class TrendLines implements ISeriesPrimitive<Time> {
  private lines: Line[] = [];
  private draft: Line | null = null;
  private segs: Seg[] = [];
  private p: SeriesAttachedParameter<Time> | null = null;

  constructor(private color: string, private draftColor: string) {}

  attached(p: SeriesAttachedParameter<Time>) { this.p = p; }
  detached() { this.p = null; }

  set(lines: Line[], draft: Line | null) {
    this.lines = lines;
    this.draft = draft;
    this.p?.requestUpdate();
  }

  updateAllViews() {
    const p = this.p;
    this.segs = [];
    if (!p) return;
    const x = (a: Anchor) => p.chart.timeScale().timeToCoordinate(a.t as UTCTimestamp);
    const y = (a: Anchor) => p.series.priceToCoordinate(a.p);
    const add = (l: Line, draft: boolean) => {
      const [x1, y1, x2, y2] = [x(l[0]), y(l[0]), x(l[1]), y(l[1])];
      if (x1 != null && y1 != null && x2 != null && y2 != null) this.segs.push({ x1, y1, x2, y2, draft });
    };
    this.lines.forEach((l) => add(l, false));
    if (this.draft) add(this.draft, true);
  }

  paneViews(): IPrimitivePaneView[] {
    const renderer: IPrimitivePaneRenderer = {
      draw: (target) => target.useBitmapCoordinateSpace(({ context: c, horizontalPixelRatio: h, verticalPixelRatio: v }) => {
        for (const s of this.segs) {
          c.strokeStyle = c.fillStyle = s.draft ? this.draftColor : this.color;
          c.lineWidth = 2 * h;
          c.setLineDash(s.draft ? [6 * h, 4 * h] : []);
          c.beginPath();
          c.moveTo(s.x1 * h, s.y1 * v);
          c.lineTo(s.x2 * h, s.y2 * v);
          c.stroke();
          for (const [px, py] of [[s.x1, s.y1], [s.x2, s.y2]]) {
            c.beginPath();
            c.arc(px * h, py * v, 3 * h, 0, Math.PI * 2);
            c.fill();
          }
        }
        c.setLineDash([]);
      }),
    };
    return [{ renderer: () => renderer }];
  }
}
