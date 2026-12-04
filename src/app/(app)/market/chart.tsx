"use client";
import { useEffect, useRef, useState } from "react";
import { CandlestickSeries, HistogramSeries, LineSeries, createChart, type IChartApi, type UTCTimestamp } from "lightweight-charts";
import { cx } from "@/components/ui";

type Bar = { t: number; o?: number; h?: number; l?: number; c: number; v?: number };
const RANGES = [["1d", "1D"], ["1m", "1M"], ["6m", "6M"], ["1y", "1Y"], ["5y", "5Y"], ["all", "All"]] as const;

// chart time is fake epoch seconds: day N = N * 86400, plus slot * 300 for 5-minute bars
const label = (t: number) => {
  const day = Math.floor(t / 86400), slot = Math.round((t % 86400) / 300);
  if (t % 86400 === 0) return `Day ${day}`;
  const m = 555 + slot * 5;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

export function PriceChart({ id, title }: { id: number; title: string }) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const [range, setRange] = useState<(typeof RANGES)[number][0]>("1d");
  const [state, setState] = useState<"loading" | "ready" | "empty" | "error">("loading");

  useEffect(() => {
    const el = box.current!;
    const css = getComputedStyle(document.documentElement);
    const v = (n: string) => css.getPropertyValue(`--color-${n}`).trim();
    const c = createChart(el, {
      autoSize: true,
      layout: { background: { color: "transparent" }, textColor: v("muted"), fontFamily: getComputedStyle(el).fontFamily, attributionLogo: true },
      grid: { vertLines: { color: v("line") }, horzLines: { color: v("line") } },
      rightPriceScale: { borderColor: v("line") },
      timeScale: { borderColor: v("line"), tickMarkFormatter: (t: number) => label(t), fixLeftEdge: true, fixRightEdge: true },
      localization: { timeFormatter: (t: number) => label(t), priceFormatter: (p: number) => (p / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) },
      crosshair: { vertLine: { color: v("muted") }, horzLine: { color: v("muted") } },
    });
    chart.current = c;
    return () => { c.remove(); chart.current = null; };
  }, []);

  useEffect(() => {
    let stop = false, timer: ReturnType<typeof setTimeout>;
    const css = getComputedStyle(document.documentElement);
    const v = (n: string) => css.getPropertyValue(`--color-${n}`).trim();
    let series: ReturnType<IChartApi["addSeries"]>[] = [];
    const load = async (first: boolean) => {
      try {
        const r = await fetch(`/api/market/chart?id=${id}&range=${range}`, { cache: "no-store" });
        if (!r.ok) throw new Error();
        const { bars, line } = (await r.json()) as { bars: Bar[]; line?: boolean };
        const c = chart.current;
        if (stop || !c) return;
        series.forEach((s) => c.removeSeries(s));
        series = [];
        if (!bars.length) { setState("empty"); return; }
        const time = (t: number) => t as UTCTimestamp;
        if (line || bars[0].o == null) {
          const s = c.addSeries(LineSeries, { color: v("orange"), lineWidth: 2, priceLineVisible: false });
          s.setData(bars.map((b) => ({ time: time(b.t), value: b.c })));
          series.push(s);
        } else {
          const s = c.addSeries(CandlestickSeries, { upColor: v("bone"), downColor: v("red"), wickUpColor: v("bone"), wickDownColor: v("red"), borderVisible: false, priceLineVisible: false });
          s.setData(bars.map((b) => ({ time: time(b.t), open: b.o!, high: b.h!, low: b.l!, close: b.c })));
          const vol = c.addSeries(HistogramSeries, { priceScaleId: "vol", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
          vol.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
          vol.setData(bars.map((b) => ({ time: time(b.t), value: b.v ?? 0, color: v("line") })));
          series.push(s, vol);
        }
        if (first) c.timeScale().fitContent();
        setState("ready");
      } catch {
        if (!stop) setState("error");
      }
      // the 1D chart follows the session; longer ranges only change once a day
      if (!stop && range === "1d") timer = setTimeout(() => load(false), 10_000);
    };
    load(true);
    return () => { stop = true; clearTimeout(timer); };
  }, [id, range]);

  return (
    <section aria-label={`${title} price chart`}>
      <div role="tablist" aria-label="Chart range" className="mb-3 flex gap-1">
        {RANGES.map(([k, l]) => (
          <button key={k} role="tab" aria-selected={range === k} onClick={() => { if (k !== range) { setState("loading"); setRange(k); } }}
            className={cx("min-h-9 min-w-11 border px-2 font-display text-sm font-semibold uppercase tracking-[0.08em] transition-colors duration-150", range === k ? "border-orange text-orange" : "border-line text-muted hover:text-bone")}>
            {l}
          </button>
        ))}
      </div>
      <div className="relative h-72 border border-line md:h-96">
        <div ref={box} className="absolute inset-0" />
        {state !== "ready" && (
          <p className="absolute inset-0 grid place-items-center text-sm text-muted" role="status">
            {state === "loading" ? "Loading chart…" : state === "empty" ? (range === "1d" ? "No trades yet today." : "No history yet.") : "Couldn’t load the chart. It will retry when you switch range."}
          </p>
        )}
      </div>
    </section>
  );
}
