"use client";
import { useEffect, useRef, useState } from "react";
import { cx } from "@/components/ui";
import { prefersStill, runShader } from "@/components/gpu/run-shader";

// The logo's fulcrum as an LED triangle lighting the floor (after vgpu's "Triangle LED Hero").
// Light leaves each edge only on its outer side, so the solid triangle shadows itself.
const WGSL = /* wgsl */ `
struct U { res: vec2f, pointer: vec2f, time: f32, heat: f32, pad: vec2f };
@group(0) @binding(0) var<uniform> u: U;

const ORANGE = vec3f(0.888, 0.122, 0.005); // brand #f2620f, linear
const BONE = vec3f(0.913, 0.896, 0.863);   // brand #f5f3ef, linear
const NIGHT = vec3f(0.0044, 0.0040, 0.0037); // brand #0e0d0c, linear
const LEDS = 20;

fn seg(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let pa = p - a; let ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}
fn hash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(12.9898, 78.233))) * 43758.5453); }

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let px = uv * u.res;
  let r = min(u.res.x, u.res.y) * 0.18;
  let c = u.res - vec2f(r * 2.1, r * 1.8); // anchored bottom-right so it clears the headline at any height
  let s = 0.8660254;
  let v = array(c + vec2f(0.0, -r), c + vec2f(s * r, 0.5 * r), c + vec2f(-s * r, 0.5 * r));

  var light = vec3f(0.0);
  var nearest = 1e9;
  var dot_col = vec3f(0.0);
  var inside = true;
  for (var e = 0; e < 3; e++) {
    let a = v[e];
    let b = v[(e + 1) % 3];
    let n = normalize(vec2f(b.y - a.y, a.x - b.x)); // outward on screen (y down)
    let side = dot(px - a, n);
    if (side > 0.0) { inside = false; }
    for (var i = 0; i < LEDS; i++) {
      let t = (f32(i) + 0.5) / f32(LEDS);
      let q = mix(a, b, t);
      let d = px - q;
      let dist = length(d);
      let wave = 0.55 + 0.45 * sin(6.2831853 * ((f32(e) + t) / 3.0 * 2.0 - u.time * 0.12));
      let hot = exp(-dot(q - u.pointer, q - u.pointer) / (r * r * 0.3)) * u.heat;
      let col = mix(ORANGE, BONE, hot) * (wave + hot * 1.6);
      if (dist < nearest) { nearest = dist; dot_col = col; }
      if (side > 0.0) {
        let facing = max(dot(d, n) / max(dist, 0.001), 0.0);
        light += col * facing * (r * 0.06) / (dist + r * 0.06) * exp(-dist / (r * 0.75)) * (6.0 / f32(LEDS));
      }
    }
  }

  let edge = min(seg(px, v[0], v[1]), min(seg(px, v[1], v[2]), seg(px, v[2], v[0])));
  let grain = hash(floor(px * 0.5));
  var col = light * (0.88 + 0.24 * grain); // a little floor texture where the light lands
  if (inside) {
    col = -NIGHT * 0.5 + ORANGE * 0.03 * exp(-edge / (r * 0.04)); // darker than the floor: a solid body
  }
  // the emitters themselves: bright dots with a small halo
  col += dot_col * (3.0 * smoothstep(r * 0.022, r * 0.008, nearest) + 0.35 * exp(-nearest / (r * 0.035)));
  col = NIGHT + (1.0 - exp(-col)); // tone map, keeping the page's Night as black
  let srgb = pow(col, vec3f(1.0 / 2.2)) + (hash(px + 7.0) - 0.5) / 255.0; // dither against banding
  return vec4f(srgb, 1.0);
}
`;

/** Desktop-only decoration behind the login brand panel; the panel reads the same without it. */
export function FulcrumHero() {
  const ref = useRef<HTMLCanvasElement>(null);
  const [live, setLive] = useState(false);

  useEffect(() => {
    const canvas = ref.current;
    const host = canvas?.parentElement?.parentElement; // the brand panel, so the text above it still steers the light
    if (!canvas || !host || !window.matchMedia("(min-width: 768px)").matches) return;
    const still = prefersStill();
    let px = -1e5, py = -1e5, heat = 0, target = 0, last = 0, moved = true, cancelled = false;
    let stop: (() => void) | undefined;
    const move = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const k = canvas.width / Math.max(1, rect.width);
      px = (e.clientX - rect.left) * k;
      py = (e.clientY - rect.top) * k;
      target = 1;
      moved = true;
    };
    const leave = () => { target = 0; };
    host.addEventListener("pointermove", move, { passive: true });
    host.addEventListener("pointerleave", leave);

    runShader(canvas, WGSL, 8, (u, now) => {
      const dt = Math.min((now - (last || now)) / 1000, 0.1);
      last = now;
      const before = heat;
      heat += (target - heat) * (still ? 1 : 1 - Math.exp(-6 * dt));
      u[2] = px; u[3] = py; u[4] = still ? 0 : now / 1000; u[5] = heat;
      const changed = !still || moved || Math.abs(heat - before) > 1e-4;
      moved = false;
      return changed;
    }, () => setLive(false))
      .then((s) => { if (cancelled) s(); else { stop = s; setLive(true); } })
      .catch((e) => console.warn("Login hero: staying flat.", e)); // no WebGPU: the panel reads the same without it

    return () => {
      cancelled = true;
      stop?.();
      host.removeEventListener("pointermove", move);
      host.removeEventListener("pointerleave", leave);
    };
  }, []);

  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 hidden md:block">
      <canvas ref={ref} className={cx("size-full transition-opacity duration-300", live ? "opacity-100" : "opacity-0")} />
    </div>
  );
}
