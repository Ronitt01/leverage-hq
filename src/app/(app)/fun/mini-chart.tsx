"use client";
import { useEffect, useRef } from "react";
import { CandlestickSeries, createChart, type UTCTimestamp } from "lightweight-charts";

type Bar = { o: number; h: number; l: number; c: number };
const NONE: Bar[] = []; // stable default, so the chart isn't rebuilt on every render

/** Small fixed candlestick chart for Chart Call. Bars in `after` (the revealed days) are drawn in orange. */
export function MiniChart({ bars, after = NONE, label }: { bars: Bar[]; after?: Bar[]; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current!;
    const css = getComputedStyle(document.documentElement);
    const v = (n: string) => css.getPropertyValue(`--color-${n}`).trim();
    const c = createChart(el, {
      autoSize: true,
      layout: { background: { color: "transparent" }, textColor: v("muted"), fontFamily: getComputedStyle(el).fontFamily, attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { color: v("raise") } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.1, bottom: 0.1 } },
      timeScale: { visible: false, fixLeftEdge: true, fixRightEdge: true },
      handleScroll: false,
      handleScale: false,
      crosshair: { vertLine: { visible: false, labelVisible: false }, horzLine: { color: v("muted"), labelBackgroundColor: v("grey") } },
    });
    const s = c.addSeries(CandlestickSeries, { upColor: v("bone"), downColor: v("red"), wickUpColor: v("bone"), wickDownColor: v("red"), borderVisible: false, priceLineVisible: false, lastValueVisible: false });
    const orange = v("orange");
    s.setData([...bars, ...after].map((b, i) => ({
      time: ((i + 1) * 86400) as UTCTimestamp, open: b.o, high: b.h, low: b.l, close: b.c,
      ...(i >= bars.length && { color: orange, wickColor: orange }),
    })));
    c.timeScale().fitContent();
    return () => c.remove();
  }, [bars, after]);
  return <div ref={box} role="img" aria-label={label} className="h-40 w-full md:h-44" />;
}
