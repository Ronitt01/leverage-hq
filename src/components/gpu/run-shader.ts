/// <reference types="@webgpu/types" />
// Minimal WebGPU runner for one fullscreen fragment shader. The two effects that use it are
// adapted from the vgpu.sh examples (MIT, vercel-labs/vgpu); the library itself isn't needed for this.

const VERTEX = /* wgsl */ `
struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs_main(@builtin(vertex_index) i: u32) -> VOut {
  let p = array(vec2f(-1.0, -3.0), vec2f(-1.0, 1.0), vec2f(3.0, 1.0));
  var o: VOut;
  o.pos = vec4f(p[i], 0.0, 1.0);
  o.uv = vec2f(p[i].x * 0.5 + 0.5, 0.5 - p[i].y * 0.5); // y points down, like CSS
  return o;
}
`;

/**
 * Draws `code` (which must declare `@group(0) @binding(0)` uniforms and `fs_main(@location(0) uv: vec2f)`)
 * into `canvas`. `u[0..1]` is filled with the canvas size in device pixels; `frame` fills the rest and
 * returns true when the picture changed, so an idle canvas costs nothing. Throws when WebGPU is missing.
 */
export async function runShader(
  canvas: HTMLCanvasElement,
  code: string,
  floats: number,
  frame: (u: Float32Array, now: number) => boolean,
  onLost: () => void,
) {
  const gpu = navigator.gpu;
  const adapter = await gpu?.requestAdapter({ powerPreference: "low-power" });
  if (!adapter) throw new Error("WebGPU is not available in this browser.");
  const device = await adapter.requestDevice();
  const ctx = canvas.getContext("webgpu");
  if (!ctx) throw new Error("Could not get a WebGPU canvas context.");
  const format = gpu.getPreferredCanvasFormat();
  ctx.configure({ device, format, alphaMode: "opaque" });

  const shader = device.createShaderModule({ code: VERTEX + code });
  const pipeline = await device.createRenderPipelineAsync({
    layout: "auto",
    vertex: { module: shader, entryPoint: "vs_main" },
    fragment: { module: shader, entryPoint: "fs_main", targets: [{ format }] },
  });
  const u = new Float32Array(Math.ceil(floats / 4) * 4); // uniform buffers are 16-byte aligned
  const buffer = device.createBuffer({ size: u.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const bind = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer } }] });

  let dead = false;
  let dirty = true;
  let raf = 0;
  const resize = new ResizeObserver(([entry]) => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2); // cap the pixel cost on dense phone screens
    canvas.width = Math.max(1, Math.round(entry.contentRect.width * dpr));
    canvas.height = Math.max(1, Math.round(entry.contentRect.height * dpr));
    dirty = true; // resizing clears a WebGPU canvas
  });
  resize.observe(canvas);
  void device.lost.then(() => { if (!dead) onLost(); });

  const tick = (now: number) => {
    if (dead) return;
    u[0] = canvas.width;
    u[1] = canvas.height;
    if (frame(u, now) || dirty) {
      dirty = false;
      device.queue.writeBuffer(buffer, 0, u);
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginRenderPass({
        colorAttachments: [{ view: ctx.getCurrentTexture().createView(), loadOp: "clear", storeOp: "store", clearValue: [0, 0, 0, 1] }],
      });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bind);
      pass.draw(3);
      pass.end();
      device.queue.submit([encoder.finish()]);
    }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);

  return () => {
    dead = true;
    cancelAnimationFrame(raf);
    resize.disconnect();
    device.destroy();
  };
}

/** The viewer asked for less motion: effects then hold still and only redraw on input. */
export const prefersStill = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
