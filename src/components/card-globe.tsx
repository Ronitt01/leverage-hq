"use client";

import { useEffect, useRef } from "react";
import { startGlobe } from "./globe";

/** The live, turning Earth on the member card. Draws over its still picture once the textures load; stays still for reduced motion. */
export function CardGlobe() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    return startGlobe(ref.current, "/art/earth-day.jpg", "/art/earth-aux.jpg", { lon: 70 });
  }, []);
  return <canvas ref={ref} aria-hidden />;
}
