"use client";
import { useEffect, useRef } from "react";
import { CandlestickSeries, createChart } from "lightweight-charts";

type Bar = { d: string; o: number; h: number; l: number; c: number };
const rupees = (p: number) => (p / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Daily candles up to the day being played; real dates. The server only ever sends bars up to today. */
export function LessonChart({ bars, label }: { bars: Bar[]; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current!;
    const css = getComputedStyle(document.documentElement);
    const v = (n: string) => css.getPropertyValue(`--color-${n}`).trim();
    const c = createChart(el, {
      autoSize: true,
      layout: { background: { color: "transparent" }, textColor: v("muted"), fontFamily: getComputedStyle(el).fontFamily, attributionLogo: true },
      grid: { vertLines: { color: v("raise") }, horzLines: { color: v("raise") } },
      rightPriceScale: { borderColor: v("line") },
      timeScale: { borderColor: v("line"), rightOffset: 3 },
      crosshair: { vertLine: { color: v("muted"), labelBackgroundColor: v("grey") }, horzLine: { color: v("muted"), labelBackgroundColor: v("grey") } },
      handleScroll: false, handleScale: false,
    });
    const s = c.addSeries(CandlestickSeries, {
      upColor: v("bone"), downColor: v("red"), wickUpColor: v("bone"), wickDownColor: v("red"), borderVisible: false,
      priceFormat: { type: "custom", minMove: 1, formatter: rupees },
    });
    s.setData(bars.map((b) => ({ time: b.d, open: b.o, high: b.h, low: b.l, close: b.c })));
    c.timeScale().fitContent();
    return () => c.remove();
  }, [bars]);
  return <div ref={box} role="img" aria-label={label} className="h-72 w-full md:h-96" />;
}
