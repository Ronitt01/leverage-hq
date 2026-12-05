"use client";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { CandlestickSeries, HistogramSeries, LineSeries, LineStyle, createChart, type IChartApi, type ISeriesApi, type SeriesType, type UTCTimestamp } from "lightweight-charts";
import { cx } from "@/components/ui";
import { bollinger, ema, macd, rsi, sma, vwap } from "@/lib/market/indicators";

type Bar = { t: number; o?: number; h?: number; l?: number; c: number; v?: number };
const RANGES = [["1d", "1D"], ["1m", "1M"], ["6m", "6M"], ["1y", "1Y"], ["5y", "5Y"], ["all", "All"]] as const;

// color is a design token; dashed lines tell apart indicators that share one
const INDICATORS = [
  { id: "ema5", label: "EMA 5", color: "gold" },
  { id: "ema20", label: "EMA 20", color: "orange" },
  { id: "sma50", label: "SMA 50", color: "bone", dashed: true },
  { id: "bb", label: "Bollinger", color: "muted" },
  { id: "vwap", label: "VWAP", color: "gold", dashed: true },
  { id: "rsi", label: "RSI 14", color: "gold" },
  { id: "macd", label: "MACD", color: "orange" },
] as const;
type Ind = (typeof INDICATORS)[number]["id"];
const SAVED = "leverage.chart.indicators";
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
// prices are paise; set per series (not chart-wide) so RSI keeps its own 0–100 scale
const RUPEES = { type: "custom" as const, minMove: 1, formatter: (p: number) => (p / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) };
const BTN = "min-h-9 border px-2 font-display text-sm font-semibold uppercase tracking-[0.08em] transition-colors duration-150";

export function PriceChart({ id, title }: { id: number; title: string }) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const [range, setRange] = useState<(typeof RANGES)[number][0]>("1d");
  const [state, setState] = useState<"loading" | "ready" | "empty" | "error">("loading");
  const [data, setData] = useState<{ bars: Bar[]; line: boolean; fit: boolean } | null>(null);
  const saved = useSyncExternalStore(subscribe, () => localStorage.getItem(SAVED) ?? "[]", () => "[]");
  const on = useMemo(() => parse(saved), [saved]);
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
      grid: { vertLines: { color: v("line") }, horzLines: { color: v("line") } },
      rightPriceScale: { borderColor: v("line") },
      timeScale: { borderColor: v("line"), tickMarkFormatter: (t: number) => label(t), fixLeftEdge: true, fixRightEdge: true },
      localization: { timeFormatter: (t: number) => label(t) },
      crosshair: { vertLine: { color: v("muted") }, horzLine: { color: v("muted") } },
    });
    chart.current = c;
    return () => { c.remove(); chart.current = null; };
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

  const vwapOk = range === "1d" && !!data && !data.line;

  useEffect(() => {
    const c = chart.current;
    if (!c || !data?.bars.length) return;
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

    if (data.line) {
      plot(bars.map((b) => b.c), "orange", 0, { lineWidth: 2, lastValueVisible: true, crosshairMarkerVisible: true });
    } else {
      const s = c.addSeries(CandlestickSeries, { upColor: v("bone"), downColor: v("red"), wickUpColor: v("bone"), wickDownColor: v("red"), borderVisible: false, priceLineVisible: false, priceFormat: RUPEES });
      s.setData(bars.map((b) => ({ time: time(b.t), open: b.o!, high: b.h!, low: b.l!, close: b.c })));
      const vol = c.addSeries(HistogramSeries, { priceScaleId: "vol", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
      vol.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
      vol.setData(bars.map((b) => ({ time: time(b.t), value: b.v ?? 0, color: v("line") })));
      made.push(s, vol);
    }

    const closes = bars.map((b) => b.c);
    const dashed = { lineStyle: LineStyle.Dashed };
    if (on.has("ema5")) plot(ema(closes, 5), "gold");
    if (on.has("ema20")) plot(ema(closes, 20), "orange");
    if (on.has("sma50")) plot(sma(closes, 50), "bone", 0, dashed);
    if (on.has("bb")) {
      const b = bollinger(closes, 20, 2);
      plot(b.upper, "muted");
      plot(b.mid, "muted", 0, { lineStyle: LineStyle.Dotted });
      plot(b.lower, "muted");
    }
    if (on.has("vwap") && vwapOk) plot(vwap(bars.map((b) => ({ h: b.h!, l: b.l!, c: b.c, v: b.v ?? 0 }))), "gold", 0, dashed);

    let pane = 0;
    if (on.has("rsi")) {
      const s = plot(rsi(closes, 14), "gold", ++pane, {
        lastValueVisible: true,
        priceFormat: { type: "custom", formatter: (x: number) => x.toFixed(0), minMove: 1 },
        autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }),
      });
      for (const price of [70, 30]) s.createPriceLine({ price, color: v("muted"), lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: "" });
    }
    if (on.has("macd")) {
      const m = macd(closes);
      const h = c.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false, priceFormat: RUPEES }, ++pane);
      h.setData(m.hist.flatMap((x, i) => (x === null ? [] : [{ time: time(bars[i].t), value: x, color: v(x >= 0 ? "grey" : "red") }])));
      made.push(h);
      plot(m.line, "orange", pane, { lastValueVisible: true });
      plot(m.signal, "gold", pane);
    }
    // price gets most of the height; RSI and MACD share the rest
    c.panes().forEach((p, i) => p.setStretchFactor(i === 0 ? 3 : 1));
    if (data.fit) c.timeScale().fitContent();

    return () => { if (chart.current) made.forEach((s) => chart.current!.removeSeries(s)); };
  }, [data, on, vwapOk]);

  const panes = (on.has("rsi") ? 1 : 0) + (on.has("macd") ? 1 : 0);
  return (
    <section aria-label={`${title} price chart`}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Chart range" className="flex gap-1">
          {RANGES.map(([k, l]) => (
            <button key={k} role="tab" aria-selected={range === k} onClick={() => { if (k !== range) { setState("loading"); setRange(k); } }}
              className={cx(BTN, "min-w-11", range === k ? "border-orange text-orange" : "border-line text-muted hover:text-bone")}>
              {l}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Indicators" className="flex flex-wrap gap-1">
          {INDICATORS.map((ind) => {
            const disabled = ind.id === "vwap" && !vwapOk;
            return (
              <button key={ind.id} type="button" aria-pressed={on.has(ind.id)} disabled={disabled} onClick={() => toggle(ind.id)}
                title={disabled ? "VWAP needs the 1D chart of a stock" : undefined}
                className={cx(BTN, "flex items-center gap-1.5 disabled:cursor-not-allowed disabled:opacity-40", on.has(ind.id) && !disabled ? "border-bone text-bone" : "border-line text-muted hover:text-bone")}>
                <span aria-hidden className="w-3" style={{ borderTop: `2px ${"dashed" in ind ? "dashed" : "solid"} var(--color-${ind.color})` }} />
                {ind.label}
              </button>
            );
          })}
        </div>
      </div>
      <div className={cx("relative border border-line", panes ? "h-[26rem] md:h-[34rem]" : "h-72 md:h-96")}>
        <div ref={box} className="absolute inset-0" />
        {state !== "ready" && (
          <p className="absolute inset-0 grid place-items-center text-sm text-muted" role="status">
            {state === "loading" ? "Loading chart…" : state === "empty" ? (range === "1d" ? "No trades yet today." : "No history yet.") : "Couldn’t load the chart. It will retry when you switch range."}
          </p>
        )}
      </div>
      {on.size > 0 && <p className="mt-2 text-sm text-muted">Indicators are worked out from the prices shown, so short ranges need a few bars before a line appears.</p>}
    </section>
  );
}
