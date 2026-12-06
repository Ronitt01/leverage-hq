"use client";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { CandlestickSeries, HistogramSeries, LineSeries, LineStyle, createChart, type IChartApi, type ISeriesApi, type MouseEventParams, type SeriesType, type Time, type UTCTimestamp } from "lightweight-charts";
import { cx } from "@/components/ui";
import { bollinger, ema, macd, rsi, sma, vwap } from "@/lib/market/indicators";
import { TrendLines, type Anchor, type Line } from "./trendlines";

type Bar = { t: number; o?: number; h?: number; l?: number; c: number; v?: number };
const RANGES = [["1d", "1D"], ["1m", "1M"], ["6m", "6M"], ["1y", "1Y"], ["5y", "5Y"], ["all", "All"]] as const;

// color is a design token; dashed lines tell apart indicators that share one
const INDICATORS = [
  { id: "ema5", label: "EMA 5", about: "Exponential moving average, 5 bars", color: "gold" },
  { id: "ema20", label: "EMA 20", about: "Exponential moving average, 20 bars", color: "orange" },
  { id: "sma50", label: "SMA 50", about: "Simple moving average, 50 bars", color: "bone", dashed: true },
  { id: "bb", label: "BB 20, 2", about: "Bollinger Bands, 20 bars, 2 deviations", color: "muted" },
  { id: "vwap", label: "VWAP", about: "Volume-weighted average price, 1D only", color: "gold", dashed: true },
  { id: "rsi", label: "RSI 14", about: "Relative strength index, own pane", color: "gold" },
  { id: "macd", label: "MACD 12, 26, 9", about: "Moving average convergence divergence, own pane", color: "orange" },
] as const;
type Ind = (typeof INDICATORS)[number]["id"];
const SAVED = "leverage.chart.indicators";
// trendlines are saved per stock, apart for the 1D chart (5-minute bars) and the daily ranges, since their times differ
const LINES = "leverage.chart.lines";

// the picked indicators live in localStorage, so they follow the member from stock to stock (and across tabs)
const subscribe = (cb: () => void) => {
  window.addEventListener("storage", cb);
  window.addEventListener(SAVED, cb);
  return () => { window.removeEventListener("storage", cb); window.removeEventListener(SAVED, cb); };
};
const parse = (raw: string) => {
  try { return new Set<Ind>(JSON.parse(raw)); } catch { return new Set<Ind>(); }
};

// chart time is fake epoch seconds: day N = N * 86400, plus slot * 300 for 5-minute bars
const label = (t: number) => {
  const day = Math.floor(t / 86400), slot = Math.round((t % 86400) / 300);
  if (t % 86400 === 0) return `Day ${day}`;
  const m = 555 + slot * 5;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};
const rupees = (p: number) => (p / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// prices are paise; set per series (not chart-wide) so RSI keeps its own 0–100 scale
const RUPEES = { type: "custom" as const, minMove: 1, formatter: rupees };
const compact = new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 });
const TOOL = "h-8 shrink-0 px-2 font-display text-sm font-semibold uppercase tracking-[0.08em] transition-colors duration-150";

function compute(bars: Bar[], on: Set<Ind>, vwapOk: boolean) {
  const c = bars.map((b) => b.c);
  return {
    ema5: on.has("ema5") ? ema(c, 5) : null,
    ema20: on.has("ema20") ? ema(c, 20) : null,
    sma50: on.has("sma50") ? sma(c, 50) : null,
    bb: on.has("bb") ? bollinger(c, 20, 2) : null,
    vwap: on.has("vwap") && vwapOk ? vwap(bars.map((b) => ({ h: b.h!, l: b.l!, c: b.c, v: b.v ?? 0 }))) : null,
    rsi: on.has("rsi") ? rsi(c, 14) : null,
    macd: on.has("macd") ? macd(c) : null,
  };
}

const Swatch = ({ ind }: { ind: (typeof INDICATORS)[number] }) => (
  <span aria-hidden className="w-3 shrink-0" style={{ borderTop: `2px ${"dashed" in ind ? "dashed" : "solid"} var(--color-${ind.color})` }} />
);

export function PriceChart({ id, title }: { id: number; title: string }) {
  const frame = useRef<HTMLElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const [range, setRange] = useState<(typeof RANGES)[number][0]>("1d");
  const [kind, setKind] = useState<"candles" | "line">("candles");
  const [state, setState] = useState<"loading" | "ready" | "empty" | "error">("loading");
  const [data, setData] = useState<{ bars: Bar[]; line: boolean; fit: boolean } | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [menu, setMenu] = useState(false);
  const [full, setFull] = useState(false);

  const saved = useSyncExternalStore(subscribe, () => localStorage.getItem(SAVED) ?? "[]", () => "[]");
  const on = useMemo(() => parse(saved), [saved]);
  const linesKey = `${LINES}.${id}.${range === "1d" ? "day" : "daily"}`;
  const rawLines = useSyncExternalStore(subscribe, () => localStorage.getItem(linesKey) ?? "[]", () => "[]");
  const lines = useMemo<Line[]>(() => { try { return JSON.parse(rawLines); } catch { return []; } }, [rawLines]);
  const saveLines = (next: Line[]) => {
    if (next.length) localStorage.setItem(linesKey, JSON.stringify(next)); else localStorage.removeItem(linesKey);
    window.dispatchEvent(new Event(SAVED));
  };
  const [drawing, setDrawing] = useState(false);
  const [draft, setDraft] = useState<Line | null>(null); // first point fixed, the second follows the pointer
  const main = useRef<ISeriesApi<SeriesType> | null>(null);
  const prim = useRef<TrendLines | null>(null);
  const toggle = (k: Ind) => {
    const next = new Set(on);
    if (!next.delete(k)) next.add(k);
    localStorage.setItem(SAVED, JSON.stringify([...next]));
    window.dispatchEvent(new Event(SAVED));
  };

  useEffect(() => {
    const el = box.current!;
    const css = getComputedStyle(document.documentElement);
    const v = (n: string) => css.getPropertyValue(`--color-${n}`).trim();
    const c = createChart(el, {
      autoSize: true,
      layout: { background: { color: "transparent" }, textColor: v("muted"), fontFamily: getComputedStyle(el).fontFamily, attributionLogo: true, panes: { separatorColor: v("line") } },
      grid: { vertLines: { color: v("raise") }, horzLines: { color: v("raise") } },
      rightPriceScale: { borderColor: v("line"), scaleMargins: { top: 0.14, bottom: 0.08 } },
      timeScale: { borderColor: v("line"), tickMarkFormatter: (t: number) => label(t), rightOffset: 4 },
      localization: { timeFormatter: (t: number) => label(t) },
      crosshair: { vertLine: { color: v("muted"), labelBackgroundColor: v("grey") }, horzLine: { color: v("muted"), labelBackgroundColor: v("grey") } },
    });
    c.subscribeCrosshairMove((p) => setHover(typeof p.time === "number" ? p.time : null));
    chart.current = c;
    const onFull = () => setFull(document.fullscreenElement === frame.current);
    document.addEventListener("fullscreenchange", onFull);
    return () => { document.removeEventListener("fullscreenchange", onFull); c.remove(); chart.current = null; };
  }, []);

  useEffect(() => {
    let stop = false, timer: ReturnType<typeof setTimeout>;
    const load = async (first: boolean) => {
      try {
        const r = await fetch(`/api/market/chart?id=${id}&range=${range}`, { cache: "no-store" });
        if (!r.ok) throw new Error();
        const { bars, line } = (await r.json()) as { bars: Bar[]; line?: boolean };
        if (stop) return;
        setData({ bars, line: !!line || !bars.length || bars[0].o == null, fit: first });
        setState(bars.length ? "ready" : "empty");
      } catch {
        if (!stop) setState("error");
      }
      // the 1D chart follows the session; longer ranges only change once a day
      if (!stop && range === "1d") timer = setTimeout(() => load(false), 10_000);
    };
    load(true);
    return () => { stop = true; clearTimeout(timer); };
  }, [id, range]);

  // close the indicator menu on Escape or a click outside it
  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !(e.target as Element).closest("[data-ind-menu]")) setMenu(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", close); };
  }, [menu]);

  const vwapOk = range === "1d" && !!data && !data.line;
  const candles = !!data && !data.line && kind === "candles";
  // VWAP stays picked for when the member goes back to 1D, but it isn't drawn or counted elsewhere
  const shown = (k: Ind) => on.has(k) && (k !== "vwap" || vwapOk);
  const count = INDICATORS.filter((i) => shown(i.id)).length;
  const calc = useMemo(() => (data?.bars.length ? compute(data.bars, on, vwapOk) : null), [data, on, vwapOk]);

  useEffect(() => {
    const c = chart.current;
    if (!c || !data?.bars.length || !calc) return;
    const css = getComputedStyle(document.documentElement);
    const v = (n: string) => css.getPropertyValue(`--color-${n}`).trim();
    const { bars } = data;
    const time = (t: number) => t as UTCTimestamp;
    const made: ISeriesApi<SeriesType>[] = [];
    const points = (vals: (number | null)[]) => vals.flatMap((x, i) => (x === null ? [] : [{ time: time(bars[i].t), value: x }]));
    const plot = (vals: (number | null)[], color: string, pane = 0, extra: object = {}) => {
      const s = c.addSeries(LineSeries, { color: v(color), lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, priceFormat: RUPEES, ...extra }, pane);
      s.setData(points(vals));
      made.push(s);
      return s;
    };

    if (candles) {
      const s = c.addSeries(CandlestickSeries, { upColor: v("bone"), downColor: v("red"), wickUpColor: v("bone"), wickDownColor: v("red"), borderVisible: false, priceFormat: RUPEES });
      s.setData(bars.map((b) => ({ time: time(b.t), open: b.o!, high: b.h!, low: b.l!, close: b.c })));
      made.push(s);
    } else {
      plot(bars.map((b) => b.c), "orange", 0, { lineWidth: 2, lastValueVisible: true, priceLineVisible: true, crosshairMarkerVisible: true });
    }
    main.current = made[0];
    prim.current ??= new TrendLines(v("gold"), v("muted"));
    made[0].attachPrimitive(prim.current);
    if (!data.line) {
      const vol = c.addSeries(HistogramSeries, { priceScaleId: "vol", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
      vol.priceScale().applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } });
      // up bars grey, down bars red, both faint so they sit behind the price
      vol.setData(bars.map((b) => ({ time: time(b.t), value: b.v ?? 0, color: `${v(b.c >= (b.o ?? b.c) ? "grey" : "red")}66` })));
      made.push(vol);
    }

    const dashed = { lineStyle: LineStyle.Dashed };
    if (calc.ema5) plot(calc.ema5, "gold");
    if (calc.ema20) plot(calc.ema20, "orange");
    if (calc.sma50) plot(calc.sma50, "bone", 0, dashed);
    if (calc.bb) {
      plot(calc.bb.upper, "muted");
      plot(calc.bb.mid, "muted", 0, { lineStyle: LineStyle.Dotted });
      plot(calc.bb.lower, "muted");
    }
    if (calc.vwap) plot(calc.vwap, "gold", 0, dashed);

    let pane = 0;
    if (calc.rsi) {
      const s = plot(calc.rsi, "gold", ++pane, {
        lastValueVisible: true,
        priceFormat: { type: "custom", formatter: (x: number) => x.toFixed(0), minMove: 1 },
        autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }),
      });
      for (const price of [70, 30]) s.createPriceLine({ price, color: v("muted"), lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: "" });
    }
    if (calc.macd) {
      const m = calc.macd;
      const h = c.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false, priceFormat: RUPEES }, ++pane);
      h.setData(m.hist.flatMap((x, i) => (x === null ? [] : [{ time: time(bars[i].t), value: x, color: v(x >= 0 ? "grey" : "red") }])));
      made.push(h);
      plot(m.line, "orange", pane, { lastValueVisible: true });
      plot(m.signal, "gold", pane);
    }
    // price gets most of the height; RSI and MACD share the rest
    c.panes().forEach((p, i) => p.setStretchFactor(i === 0 ? 4 : 1));
    if (data.fit) c.timeScale().fitContent();

    return () => { main.current = null; if (chart.current) made.forEach((s) => chart.current!.removeSeries(s)); };
  }, [data, calc, candles]);

  // keep the drawn lines on the chart, including after the series is rebuilt
  useEffect(() => { prim.current?.set(lines, draft); }, [lines, draft, data, calc, candles]);

  // drawing: first click fixes one end, the line follows the pointer, the second click sets it
  useEffect(() => {
    const c = chart.current;
    if (!c || !drawing) return;
    const at = (p: MouseEventParams<Time>): Anchor | null => {
      if (typeof p.time !== "number" || !p.point || (p.paneIndex ?? 0) !== 0 || !main.current) return null;
      const price = main.current.coordinateToPrice(p.point.y);
      return price == null ? null : { t: p.time, p: Math.round(price) };
    };
    const click = (p: MouseEventParams<Time>) => {
      const a = at(p);
      if (!a) return;
      if (!draft) { setDraft([a, a]); return; }
      if (a.t === draft[0].t && a.p === draft[0].p) return; // a line needs two different points
      const next = [...lines, [draft[0], a] as Line];
      localStorage.setItem(linesKey, JSON.stringify(next));
      window.dispatchEvent(new Event(SAVED));
      setDraft(null);
      setDrawing(false);
    };
    const move = (p: MouseEventParams<Time>) => { const a = draft && at(p); if (a) setDraft([draft[0], a]); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setDraft(null); setDrawing(false); } };
    c.subscribeClick(click);
    c.subscribeCrosshairMove(move);
    document.addEventListener("keydown", esc);
    return () => { c.unsubscribeClick(click); c.unsubscribeCrosshairMove(move); document.removeEventListener("keydown", esc); };
  }, [drawing, draft, lines, linesKey]);

  // readout follows the crosshair, else the latest bar
  const bars = data?.bars ?? [];
  const at = hover === null ? bars.length - 1 : bars.findIndex((b) => b.t === hover);
  const bar = bars[at];
  const prev = bars[at - 1];
  const chg = bar && prev ? (bar.c - prev.c) / prev.c : null;
  const val = (x: number | null | undefined, f: (n: number) => string = rupees) => (x == null ? "—" : f(x));
  const readout: [Ind, string][] = [];
  if (calc && bar) {
    if (calc.ema5) readout.push(["ema5", val(calc.ema5[at])]);
    if (calc.ema20) readout.push(["ema20", val(calc.ema20[at])]);
    if (calc.sma50) readout.push(["sma50", val(calc.sma50[at])]);
    if (calc.bb) readout.push(["bb", `${val(calc.bb.upper[at])} · ${val(calc.bb.mid[at])} · ${val(calc.bb.lower[at])}`]);
    if (calc.vwap) readout.push(["vwap", val(calc.vwap[at])]);
    if (calc.rsi) readout.push(["rsi", val(calc.rsi[at], (n) => n.toFixed(1))]);
    if (calc.macd) readout.push(["macd", `${val(calc.macd.line[at])} · ${val(calc.macd.signal[at])} · ${val(calc.macd.hist[at])}`]);
  }
  const meta = (k: Ind) => INDICATORS.find((i) => i.id === k)!;
  const fullscreen = () => { (document.fullscreenElement ? document.exitFullscreen() : frame.current?.requestFullscreen())?.catch(() => {}); };

  return (
    <section ref={frame} aria-label={`${title} price chart`} className={cx("flex flex-col border border-line bg-night", full && "h-full")}>
      <div className="flex flex-wrap items-center gap-1 border-b border-line px-2 py-1">
        <span className="hidden px-2 font-display text-sm font-semibold uppercase tracking-[0.08em] text-bone sm:block">{title}</span>
        <span aria-hidden className="hidden h-5 w-px bg-line sm:block" />
        <div role="tablist" aria-label="Chart range" className="flex min-w-0 overflow-x-auto">
          {RANGES.map(([k, l]) => (
            <button key={k} role="tab" aria-selected={range === k} onClick={() => { if (k !== range) { setState("loading"); setRange(k); } }}
              className={cx(TOOL, range === k ? "text-orange" : "text-muted hover:text-bone")}>
              {l}
            </button>
          ))}
        </div>
        {data && !data.line && (
          <>
            <span aria-hidden className="hidden h-5 w-px bg-line sm:block" />
            <div role="group" aria-label="Chart type" className="hidden sm:flex">
              {(["candles", "line"] as const).map((k) => (
                <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={cx(TOOL, kind === k ? "text-bone" : "text-muted hover:text-bone")}>
                  {k === "candles" ? "Candles" : "Line"}
                </button>
              ))}
            </div>
          </>
        )}
        <span aria-hidden className="h-5 w-px bg-line" />
        <div data-ind-menu className="relative">
          <button type="button" aria-expanded={menu} aria-haspopup="true" onClick={() => setMenu(!menu)} className={cx(TOOL, menu || count ? "text-bone" : "text-muted hover:text-bone")}>
            Indicators{count > 0 && <span className="num ml-1.5 text-orange">{count}</span>}
          </button>
          {menu && (
            <div role="menu" aria-label="Indicators" className="absolute right-0 top-full z-20 mt-1 w-72 border border-line bg-night py-1 shadow-[0_8px_24px_rgb(0_0_0/0.5)] sm:left-0 sm:right-auto">
              {INDICATORS.map((ind) => {
                const disabled = ind.id === "vwap" && !vwapOk;
                return (
                  <button key={ind.id} type="button" role="menuitemcheckbox" aria-checked={shown(ind.id)} disabled={disabled} onClick={() => toggle(ind.id)}
                    className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-raise disabled:cursor-not-allowed disabled:opacity-40">
                    <span aria-hidden className={cx("grid size-4 shrink-0 place-items-center border text-xs", shown(ind.id) ? "border-orange bg-orange text-ink" : "border-line")}>{shown(ind.id) ? "✓" : ""}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm text-bone">{ind.label}</span>
                      <span className="block text-xs text-muted">{ind.about}</span>
                    </span>
                    <Swatch ind={ind} />
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <span aria-hidden className="h-5 w-px bg-line" />
        <button type="button" aria-pressed={drawing} onClick={() => { setDraft(null); setDrawing(!drawing); }} disabled={state !== "ready"} title="Draw a trendline"
          className={cx(TOOL, "flex items-center gap-1.5 disabled:opacity-40", drawing ? "text-orange" : "text-muted hover:text-bone")}>
          <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M2 13 14 3" /><circle cx="2.5" cy="12.5" r="1.5" fill="currentColor" /><circle cx="13.5" cy="3.5" r="1.5" fill="currentColor" /></svg>
          <span className="hidden sm:inline">Trendline</span><span className="sr-only sm:hidden">Draw a trendline</span>
        </button>
        {lines.length > 0 && (
          <>
            <button type="button" onClick={() => saveLines(lines.slice(0, -1))} title="Remove the last line" className={cx(TOOL, "hidden text-muted hover:text-bone sm:block")}>Undo</button>
            <button type="button" onClick={() => saveLines([])} title="Remove all lines on this chart" className={cx(TOOL, "text-muted hover:text-bone")}>
              Clear<span className="num ml-1 text-orange">{lines.length}</span>
            </button>
          </>
        )}
        <button type="button" onClick={fullscreen} aria-label={full ? "Exit full screen" : "Full screen"} title={full ? "Exit full screen" : "Full screen"}
          className={cx(TOOL, "ml-auto grid w-8 place-items-center px-0 text-muted hover:text-bone")}>
          <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.5">
            {full ? <path d="M6 1v5H1M10 1v5h5M6 15v-5H1M10 15v-5h5" /> : <path d="M1 6V1h5M15 6V1h-5M1 10v5h5M15 10v5h-5" />}
          </svg>
        </button>
      </div>

      <div className={cx("relative", full ? "flex-1" : "h-[62vh] min-h-[22rem] md:h-[min(72vh,46rem)] md:min-h-[30rem]")}>
        <div ref={box} className="absolute inset-0" />
        {bar && state === "ready" && (
          <div className="pointer-events-none absolute left-3 top-2 z-10 flex max-w-[calc(100%-5rem)] flex-col gap-0.5 text-xs">
            <p className="num flex flex-wrap gap-x-3">
              <span className="text-muted">{label(bar.t)}</span>
              {bar.o != null && <span><span className="text-muted">O</span> {rupees(bar.o)}</span>}
              {bar.h != null && <span><span className="text-muted">H</span> {rupees(bar.h)}</span>}
              {bar.l != null && <span><span className="text-muted">L</span> {rupees(bar.l)}</span>}
              <span><span className="text-muted">C</span> {rupees(bar.c)}</span>
              {chg !== null && <span className={chg >= 0 ? "text-bone" : "text-red"}>{chg >= 0 ? "+" : ""}{(chg * 100).toFixed(2)}%</span>}
              {bar.v != null && <span><span className="text-muted">Vol</span> {compact.format(bar.v)}</span>}
            </p>
            {readout.map(([k, text]) => (
              <p key={k} className="num hidden items-center gap-2 sm:flex">
                <Swatch ind={meta(k)} />
                <span className="text-muted">{meta(k).label}</span> {text}
                <button type="button" onClick={() => toggle(k)} aria-label={`Remove ${meta(k).label}`} className="pointer-events-auto px-1 text-muted hover:text-bone">×</button>
              </p>
            ))}
          </div>
        )}
        {drawing && (
          <p role="status" className="pointer-events-none absolute bottom-10 left-1/2 z-10 -translate-x-1/2 border border-line bg-night px-3 py-1.5 text-xs whitespace-nowrap text-bone">
            {draft ? "Click where the line ends" : "Click where the line starts"} · Esc cancels
          </p>
        )}
        {state !== "ready" && (
          <p className="absolute inset-0 grid place-items-center text-sm text-muted" role="status">
            {state === "loading" ? "Loading chart…" : state === "empty" ? (range === "1d" ? "No trades yet today." : "No history yet.") : "Couldn’t load the chart. It will retry when you switch range."}
          </p>
        )}
      </div>
    </section>
  );
}
