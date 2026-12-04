"use client";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Logo, cx } from "@/components/ui";
import { prefersStill, runShader } from "@/components/gpu/run-shader";

// Graphite card with the fulcrum triangle; moving towards it reveals a gold/orange foil engraving.
// Shader adapted from vgpu's "Holographic Card" (MIT): brand chamfer instead of rounded corners,
// Leverage gold and orange instead of pearl, and real text layered on top instead of baked lettering.
const WGSL = /* wgsl */ `
struct U { res: vec2f, tilt: vec2f, pointer: vec2f, hover: f32, pad: f32 };
@group(0) @binding(0) var<uniform> params: U;

const GOLD = vec3f(0.941, 0.812, 0.596);
const ORANGE = vec3f(0.949, 0.384, 0.059);
const BONE = vec3f(0.961, 0.953, 0.937);
const NIGHT = vec3f(0.055, 0.051, 0.047);

// The brand's chamfer: top-right and bottom-left corners cut (y points down).
fn chamferBox(p: vec2f, h: vec2f, cut: f32) -> f32 {
  let q = abs(p) - h;
  let box = length(max(q, vec2f(0))) + min(max(q.x, q.y), 0.0);
  return max(box, (abs(p.x - p.y) - (h.x + h.y - cut)) * 0.70710678);
}
fn segment(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let v = b - a;
  return length(p - a - v * clamp(dot(p - a, v) / dot(v, v), 0.0, 1.0));
}
fn stroke(distance: f32, width: f32, aa: f32) -> f32 {
  return 1.0 - smoothstep(width, width + aa, abs(distance));
}
fn wavelengthColor(wavelength: f32) -> vec3f {
  let response = (vec3f(wavelength) - vec3f(0.610, 0.545, 0.460)) / vec3f(0.045, 0.038, 0.032);
  let visible = smoothstep(0.380, 0.410, wavelength) * (1.0 - smoothstep(0.700, 0.780, wavelength));
  return exp(-0.5 * response * response) * visible;
}
// Reflection grating (Stam, GPU Gems ch. 8), folded into gold so the sparkle stays on-brand.
fn diffraction(across: vec2f, lightAndView: vec2f, spacing: f32) -> vec3f {
  let pathDifference = spacing * abs(dot(lightAndView, across));
  let along = dot(lightAndView, vec2f(-across.y, across.x));
  let envelope = exp(-along * along / 0.36);
  var reflected = vec3f(0);
  for (var order = 1; order <= 3; order++) {
    let m = f32(order);
    reflected += wavelengthColor(pathDifference / m) / (m * m);
  }
  return GOLD * dot(reflected, vec3f(0.333)) * envelope;
}
// Foil: orange through gold to a bone flash, instead of the original pearl.
fn foilColor(phase: f32) -> vec3f {
  let w = 0.5 + 0.5 * cos(6.2831853 * phase);
  return mix(mix(ORANGE, GOLD, smoothstep(0.0, 0.55, w)), BONE, smoothstep(0.8, 1.0, w));
}
fn grain(point: vec2f) -> f32 {
  let p = vec2u(abs(point) * 2400.0);
  var n = (p.x * 1597334677u) ^ (p.y * 3812015801u);
  n = (n ^ (n >> 16u)) * 2246822519u;
  return f32(n & 1023u) / 1023.0 - 0.5;
}
fn etchedPhase(p: vec2f) -> f32 {
  let warp = vec2f(sin(p.y * 7.0 + sin(p.x * 4.0)) * 0.085, sin(p.x * 6.0 - p.y * 3.0) * 0.07);
  let q = p + warp - vec2f(0.13, 0.08);
  let radius = length(q * vec2f(1.0, 0.76));
  return radius * 142.0 + sin(atan2(q.y, q.x) * 3.0 + radius * 8.0) * 1.7;
}
fn triangleBoundary(p: vec2f, height: f32) -> f32 {
  return max((abs(p.x) * sqrt(3.0) - p.y - height * (2.0 / 3.0)) * 0.5, p.y - height / 3.0);
}
fn triangleGrooves(edgeDistances: vec3f) -> vec2f {
  if (edgeDistances.x <= edgeDistances.y && edgeDistances.x <= edgeDistances.z) { return vec2f(0, -1); }
  if (edgeDistances.y <= edgeDistances.z) { return vec2f(-sqrt(3.0) * 0.5, 0.5); }
  return vec2f(sqrt(3.0) * 0.5, 0.5);
}
struct FractalMark { coverage: f32, across: vec2f };
fn fractalEngraving(p: vec2f, halfWidth: f32, height: f32, aa: f32) -> FractalMark {
  let apex = (height / 3.0 - p.y) / height;
  var barycentric = vec3f(apex, (1.0 - apex - p.x / halfWidth) * 0.5, (1.0 - apex + p.x / halfWidth) * 0.5);
  var cellHeight = height;
  for (var level = 0; level < 6; level++) {
    let largest = max(barycentric.x, max(barycentric.y, barycentric.z));
    if (largest < 0.5) {
      return FractalMark(stroke((0.5 - largest) * cellHeight, 0.0008, aa * 0.65), triangleGrooves(0.5 - barycentric));
    }
    var corner = vec3f(0, 0, 1);
    if (barycentric.x >= barycentric.y && barycentric.x >= barycentric.z) { corner = vec3f(1, 0, 0); }
    else if (barycentric.y >= barycentric.z) { corner = vec3f(0, 1, 0); }
    barycentric = barycentric * 2.0 - corner;
    cellHeight *= 0.5;
  }
  let leafEdge = min(barycentric.x, min(barycentric.y, barycentric.z)) * cellHeight;
  return FractalMark(stroke(leafEdge, 0.0006, aa * 0.5) * 0.65, triangleGrooves(barycentric));
}

@fragment
fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let resolution = max(params.res, vec2f(1));
  let scale = min(resolution.y, resolution.x * 1.35);
  let screen = (uv - 0.5) * resolution / scale * 2.5;
  let sx = sin(params.tilt.y); let cx = cos(params.tilt.y);
  let sy = sin(params.tilt.x); let cy = cos(params.tilt.x);
  let right = vec3f(cy, 0, -sy);
  let down = vec3f(sy * sx, cx, cy * sx);
  let normal = cross(right, down);
  let eye = vec3f(0, 0, 4.5);
  let ray = normalize(vec3f(screen, -4.5));
  let hit = eye - ray * (dot(eye, normal) / dot(ray, normal));
  let p = vec2f(dot(hit, right), dot(hit, down));
  let aa = max(length(fwidth(p)), 0.0006);
  let edge = chamferBox(p, vec2f(0.64, 0.91), 0.09);
  let silhouette = 1.0 - smoothstep(-aa, aa, edge);

  var background = NIGHT;
  let shadow = exp(-max(chamferBox(screen - vec2f(0.025, 0.06), vec2f(0.63, 0.9), 0.09), 0.0) * 22.0);
  background *= 1.0 - 0.6 * shadow;

  let hover = clamp(params.hover, 0.0, 1.0);
  let lightCenter = params.pointer * vec2f(0.64, 0.91);
  let delta = p - lightCenter;
  let sweepDistance = delta.x * 0.72 + delta.y * 0.52 + sin(p.y * 4.0 + p.x * 3.0) * 0.08;
  let bandDistance = sweepDistance / 0.36;
  let lightBand = exp(-bandDistance * bandDistance);
  let glintDistance = sweepDistance / 0.085;
  let glint = exp(-glintDistance * glintDistance);
  let spotlight = exp(-dot(delta * vec2f(1.05, 0.72), delta * vec2f(1.05, 0.72)) * 2.6);
  let light = lightBand * spotlight * hover;
  let lightDirection = normalize(vec3f(lightCenter, 1.2) - hit);
  let viewDirection = normalize(eye - hit);
  let lightAndView = vec2f(dot(lightDirection + viewDirection, right), dot(lightDirection + viewDirection, down));
  let illumination = max(dot(normal, lightDirection), 0.0) * max(dot(normal, viewDirection), 0.0);
  let tint = vec3f(0.86, 0.80, 0.70);
  let noise = grain(p + vec2f(2));
  var color = vec3f(0.082, 0.077, 0.072) + 0.008 * (0.9 - p.y);
  color += noise * (0.022 + light * 0.085);
  color += light * (vec3f(0.045) + tint * 0.065);

  let halfWidth = 0.38;
  let triangleHeight = halfWidth * sqrt(3.0);
  let top = vec2f(0, -triangleHeight * (2.0 / 3.0));
  let left = vec2f(-halfWidth, triangleHeight / 3.0);
  let rightCorner = vec2f(halfWidth, triangleHeight / 3.0);
  let triangleDistance = min(segment(p, top, left), min(segment(p, left, rightCorner), segment(p, rightCorner, top)));
  let innerBoundary = triangleBoundary(p, triangleHeight);
  let outerScale = 1.12;
  let outerBoundary = triangleBoundary(p, triangleHeight * outerScale);
  let inside = 1.0 - smoothstep(-aa * 1.5, -aa * 0.5, innerBoundary);
  let outside = smoothstep(aa * 0.5, aa * 1.5, outerBoundary);

  let contour = etchedPhase(p);
  let dx = dpdx(p);
  let dy = dpdy(p);
  let gradient = vec2f(dpdx(contour) * dy.y - dpdy(contour) * dx.y, dpdy(contour) * dx.x - dpdx(contour) * dy.x);
  let across = gradient / max(length(gradient), 0.00000001);
  let outerDiffraction = diffraction(across, lightAndView, 1.65) * illumination;
  let contours = stroke(sin(contour), 0.06, min(fwidth(contour), 1.0));
  let reveal = hover * (0.06 + 0.24 * spotlight + light * 1.15);
  let fractal = fractalEngraving(p, halfWidth, triangleHeight, aa);
  let innerDiffraction = diffraction(fractal.across, lightAndView, 1.35) * illumination;
  let foilPhase0 = dot(lightAndView, vec2f(0.48, -0.32)) + p.y * 0.32 + contour * 0.003;
  let outerFoilColor = foilColor(foilPhase0);
  let innerFoilColor = foilColor(foilPhase0 + dot(fractal.across, lightAndView) * 0.32 + 0.12);
  let foil = outerFoilColor * outside + innerFoilColor * inside;
  color += foil * light * 0.24;
  color += (foil * 0.5 + vec3f(0.5) * (inside + outside)) * glint * spotlight * hover * 0.12;
  let sparkle = pow(max(noise + 0.5, 0.0), 24.0) * glint * spotlight * hover;
  color += foil * sparkle * 0.22;
  let outerFoil = vec3f(0.12, 0.11, 0.10) + outerFoilColor * 0.65 + outerDiffraction * 0.12;
  let innerFoil = vec3f(0.12, 0.11, 0.10) + innerFoilColor * 0.65 + innerDiffraction * 0.12;
  color += (contours * 0.65 * outside * outerFoil + fractal.coverage * inside * innerFoil) * reveal;

  let foilOffset = vec2f(0.007, -0.004) + params.tilt * 0.012;
  let foilPoint = p - foilOffset;
  let echoPhase = etchedPhase(foilPoint);
  let foilLines = stroke(sin(echoPhase), 0.025, min(fwidth(echoPhase), 1.0));
  let foilFractal = fractalEngraving(foilPoint, halfWidth, triangleHeight, aa);
  let echoDiffraction = diffraction(foilFractal.across, lightAndView, 1.35) * illumination;
  color += (foilLines * 0.65 * outside * (outerFoilColor + outerDiffraction * 0.2)
    + foilFractal.coverage * inside * (innerFoilColor + echoDiffraction * 0.2)) * reveal * 0.22;
  let foilEdge = min(segment(p, top * outerScale, left * outerScale), min(segment(p, left * outerScale, rightCorner * outerScale), segment(p, rightCorner * outerScale, top * outerScale)));
  let foilAcross = triangleGrooves(vec3f(triangleHeight * outerScale / 3.0 - p.y,
    (p.y + triangleHeight * outerScale * (2.0 / 3.0) - p.x * sqrt(3.0)) * 0.5,
    (p.y + triangleHeight * outerScale * (2.0 / 3.0) + p.x * sqrt(3.0)) * 0.5));
  let foilTint = outerFoilColor * 0.8 + vec3f(0.2) + diffraction(foilAcross, lightAndView, 1.65) * illumination * 0.15;
  color += stroke(foilEdge, 0.0007, aa * 0.5) * foilTint * hover * (0.12 + light * 0.5);

  let grid = (fract((p + 1.0) * 20.0) - 0.5) / 20.0;
  let dots = stroke(length(grid), 0.0008, aa * 0.4);
  color += dots * outside * reveal * 0.17;
  let guide = abs(p) - vec2f(0.49, 0.37);
  let horizontal = stroke(guide.y, 0.0006, aa * 0.5) * (1.0 - smoothstep(0.012, 0.017, abs(guide.x)));
  let vertical = stroke(guide.x, 0.0006, aa * 0.5) * (1.0 - smoothstep(0.012, 0.017, abs(guide.y)));
  color += max(horizontal, vertical) * hover * (0.12 + light * 0.22);

  // The fulcrum outline is always visible in Bone, whatever the light.
  let outline = stroke(triangleDistance, 0.0012, aa * 0.65);
  color = mix(color, vec3f(0.46, 0.44, 0.41) + tint * light * 0.16, outline);

  let rim = stroke(edge + 0.002, 0.0008, aa * 0.7);
  let rimLight = pow(max(0.0, 1.0 - length(delta) * 0.65), 3.0) * hover;
  color = mix(color, vec3f(0.24, 0.23, 0.21) + (outerFoilColor * 0.7 + tint * 0.3) * rimLight * 0.6, rim);
  return vec4f(mix(background, color, silhouette), 1);
}
`;

// Card geometry for a 3:4 box (see the shader): the card is 1.28 × 1.82 units of a 2.5-unit-tall view.
const CARD = { left: "15.87%", top: "13.6%", width: "68.27%", height: "72.8%" };

// The photo fills the triangle's inscribed circle (centre 0,0, radius 0.219), less a small gap: r = 0.205.
const PHOTO = { left: "50%", top: `${((0.91 - 0.205) / 1.82) * 100}%`, width: `${(0.41 / 1.28) * 100}%` };

/** A member's club card: the Leverage logo, their photo and name over a foil card that reacts to the pointer. */
export function MemberCard({ name, role, username, photo }: { name: string; role: string; username: string; photo?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const face = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState(false);

  useEffect(() => {
    const el = host.current, cv = canvas.current, text = face.current;
    if (!el || !cv || !text) return;
    const still = prefersStill();
    let targetHover = 0, pointerX = 0, pointerY = 0, tiltX = 0, tiltY = 0, hover = 0, lightX = 0.2, lightY = -0.25, last = 0;
    let cancelled = false, stop: (() => void) | undefined;
    const move = (e: PointerEvent) => {
      if (!e.isPrimary) return;
      const rect = cv.getBoundingClientRect();
      const scale = Math.max(1, Math.min(rect.height, rect.width * 1.35));
      pointerX = ((e.clientX - rect.left) - rect.width / 2) / scale * 2.5 / 0.64;
      pointerY = ((e.clientY - rect.top) - rect.height / 2) / scale * 2.5 / 0.91;
      const dx = Math.max(0, Math.abs(pointerX) - 1) * scale * 0.64 / 2.5;
      const dy = Math.max(0, Math.abs(pointerY) - 1) * scale * 0.91 / 2.5;
      const near = Math.max(0, 1 - Math.hypot(dx, dy) / (scale * 1.28 / 2.5)); // starts a card-width away
      targetHover = near * near * (3 - 2 * near);
    };
    const leave = () => { targetHover = 0; };
    const up = (e: PointerEvent) => { if (e.pointerType !== "mouse") leave(); };
    el.addEventListener("pointermove", move, { passive: true });
    el.addEventListener("pointerdown", move, { passive: true });
    el.addEventListener("pointerleave", leave);
    el.addEventListener("pointercancel", leave);
    el.addEventListener("pointerup", up);

    runShader(cv, WGSL, 8, (u, now) => {
      const dt = Math.min((now - (last || now)) / 1000, 0.1);
      last = now;
      const tx = still ? 0 : Math.max(-1, Math.min(1, pointerX)) * 0.16 * targetHover;
      const ty = still ? 0 : -Math.max(-1, Math.min(1, pointerY)) * 0.12 * targetHover;
      const blend = still ? 1 : 1 - Math.exp(-10 * dt);
      const before = [tiltX, tiltY, hover, lightX, lightY];
      tiltX += (tx - tiltX) * blend;
      tiltY += (ty - tiltY) * blend;
      hover += (targetHover - hover) * blend;
      if (targetHover > 0) { lightX += (pointerX - lightX) * blend; lightY += (pointerY - lightY) * blend; }
      u[2] = tiltX; u[3] = tiltY; u[4] = lightX; u[5] = lightY; u[6] = hover;
      // the text layer tilts with the card: same rotation, perspective = the shader's 4.5-unit eye distance
      text.style.transform = `perspective(${(cv.clientHeight * 4.5) / 2.5}px) rotateY(${tiltX}rad) rotateX(${tiltY}rad)`;
      return [tiltX, tiltY, hover, lightX, lightY].some((v, i) => Math.abs(v - before[i]) > 1e-5);
    }, () => setLive(false))
      .then((s) => { if (cancelled) s(); else { stop = s; setLive(true); } })
      .catch((e) => console.warn("Member card: showing the flat card.", e)); // no WebGPU: the flat card stays

    return () => {
      cancelled = true;
      stop?.();
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerdown", move);
      el.removeEventListener("pointerleave", leave);
      el.removeEventListener("pointercancel", leave);
      el.removeEventListener("pointerup", up);
    };
  }, []);

  return (
    <div ref={host} className="relative mx-auto aspect-[3/4] w-full max-w-80 touch-pan-y select-none">
      {/* flat card for browsers without WebGPU; the live canvas fades in over it */}
      <div aria-hidden className="chamfer absolute" style={{ ...CARD, "--fill": "var(--color-raise)" } as CSSProperties}>
        <svg viewBox="-0.64 -0.91 1.28 1.82" className="absolute inset-0 size-full">
          <polygon points="0,-0.439 -0.38,0.219 0.38,0.219" fill="none" stroke="var(--color-muted)" strokeWidth="0.004" />
        </svg>
      </div>
      <canvas ref={canvas} aria-hidden className={cx("absolute inset-0 size-full transition-opacity duration-300", live ? "opacity-100" : "opacity-0")} />
      <div ref={face} className="pointer-events-none absolute flex flex-col justify-between p-[7%] will-change-transform" style={CARD}>
        <Logo sub="" />
        {photo && (
          // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed URL; next/image would cache it past expiry
          <img src={photo} alt={`Photo of ${name}`} className="absolute aspect-square -translate-x-1/2 rounded-full object-cover ring-1 ring-gold/50" style={PHOTO} />
        )}
        <div className="min-w-0 [text-shadow:0_1px_3px_var(--color-night),0_0_8px_var(--color-night)]">{/* keeps the text legible over lit foil */}
          <p className="label text-gold">{role}</p>
          <p className="mt-1 font-display text-xl font-bold leading-tight break-words text-bone">{name}</p>
          <p className="num mt-1 truncate text-sm text-muted">@{username}</p>
        </div>
      </div>
    </div>
  );
}
