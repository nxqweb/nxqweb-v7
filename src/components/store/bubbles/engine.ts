// Runs the glass bubbles and the sky of the "bubbles" store design. One hidden drawing surface draws every bubble in turn and copies it into that bubble's own canvas, so a bubble always
// moves exactly with its product while the page scrolls. Loaded only for a shop with this design. When a browser or device cannot do it the page keeps its plain glass (store-bubbles.css).
import { fitInBubble, findFlame, planPhoto } from "../../../lib/bubblePhoto";
import { bubbleShader, skyShader } from "./glsl";

const VERTEX = "#version 300 es\nin vec2 a;void main(){gl_Position=vec4(a,0,1);}";
const PHOTO_SIDE = 640; // points across: sharp enough for a bubble, quick to work out on a phone
const LOGO_SIDE = 1400;
const POP_SECONDS = 1.15;

type Program = { gl: WebGL2RenderingContext; set: (name: string, how: "uniform1f" | "uniform2f" | "uniform3f" | "uniform4f" | "uniform1i", ...values: number[]) => void };
function makeProgram(canvas: HTMLCanvasElement, fragment: string, alpha: boolean): Program | null {
  const gl = canvas.getContext("webgl2", { alpha, antialias: false, premultipliedAlpha: true, powerPreference: "low-power" });
  if (!gl || gl.isContextLost()) return null;
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(program, shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) console.warn("Store bubbles are off:", gl.getShaderInfoLog(shader));
  }
  gl.bindAttribLocation(program, 0, "a"); gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const places = new Map<string, WebGLUniformLocation | null>();
  return { gl, set(name, how, ...values) {
    if (!places.has(name)) places.set(name, gl.getUniformLocation(program, name));
    const place = places.get(name);
    if (place) (gl[how] as (at: WebGLUniformLocation, ...v: number[]) => void)(place, ...values);
  } };
}

// ---- the picture inside a bubble
type Inside = { mode: 1 | 2; picture: HTMLCanvasElement; fit: [number, number]; wick: [number, number, number, number] };
const sheet = (width: number, height: number) => Object.assign(document.createElement("canvas"), { width, height });
async function readPicture(url: string, logo: boolean): Promise<Inside | null> {
  try {
    const image = new Image();
    image.decoding = "async";
    if (/^https?:/i.test(url)) image.crossOrigin = "anonymous"; // a photo that may not be read back stays a normal picture under the glass
    image.src = url;
    await image.decode();
    const scale = Math.min(1, (logo ? LOGO_SIDE : PHOTO_SIDE) / Math.max(image.naturalWidth, image.naturalHeight));
    const [w, h] = [Math.max(1, Math.round(image.naturalWidth * scale)), Math.max(1, Math.round(image.naturalHeight * scale))];
    const full = sheet(w, h);
    const context = full.getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, w, h);
    const pixels = context.getImageData(0, 0, w, h);
    if (logo) {
      const flame = findFlame(pixels);
      return { mode: 1, picture: full, fit: fitInBubble(w, h, "float", 0.9), wick: flame ? [flame.x, flame.y, flame.half, flame.tall] : [0, 0, 0, 0] };
    }
    const plan = planPhoto(pixels);
    if (plan.mode === "fill") return { mode: 2, picture: full, fit: fitInBubble(w, h, "fill"), wick: [0, 0, 0, 0] };
    context.putImageData(pixels, 0, 0);
    const [bw, bh] = [plan.box.right - plan.box.left, plan.box.bottom - plan.box.top];
    const alone = sheet(bw, bh);
    alone.getContext("2d")?.drawImage(full, plan.box.left, plan.box.top, bw, bh, 0, 0, bw, bh);
    return { mode: 1, picture: alone, fit: fitInBubble(bw, bh, "float", 0.88), wick: [0, 0, 0, 0] };
  } catch { return null; }
}

// ---- all bubbles and the sky, on one clock
export type BubbleOptions = { url: string | null; logo?: boolean; seed: number; dim?: boolean; onReady: (ownPicture: boolean) => void };
export type Bubble = { pop: () => void; stop: () => void };
type Live = { canvas: HTMLCanvasElement; flat: CanvasRenderingContext2D; seen: boolean; inside: Inside | null; mode: number; texture: WebGLTexture | null; seed: number; dim: boolean; logo: boolean; popAt: number; stir: number; hot: boolean };
type Sky = { canvas: HTMLCanvasElement; program: Program; glow: () => Element | null };

const live = new Set<Live>();
let sky: Sky | null = null;
let brush: { canvas: HTMLCanvasElement; program: Program } | null | undefined;
let request = 0; let last = 0; let clock = 20; let slow = 0; let quality = 1; let still = false; let listening = false;
let lean: [number, number] = [0, 0]; let aim: [number, number] = [0, 0];
const lessMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)");

function getBrush() {
  if (brush === undefined) {
    const canvas = sheet(16, 16); const program = makeProgram(canvas, bubbleShader, true);
    brush = program ? { canvas, program } : null;
    if (brush) canvas.addEventListener("webglcontextlost", () => { brush = undefined; live.forEach((bubble) => { bubble.texture = null; }); }); // drawn again from scratch on the next frame
  }
  return brush;
}

function drawBubble(bubble: Live) {
  const tool = getBrush();
  const box = bubble.canvas.clientWidth;
  if (!tool || !box) return;
  const { gl, set } = tool.program;
  const side = Math.max(32, Math.round(box * Math.min(window.devicePixelRatio || 1, bubble.logo ? 2 : 1.75) * quality));
  if (bubble.canvas.width !== side) { bubble.canvas.width = side; bubble.canvas.height = side; }
  if (tool.canvas.width < side) { tool.canvas.width = side; tool.canvas.height = side; } // grows to the biggest bubble and stays there
  if (bubble.inside && !bubble.texture) {
    bubble.texture = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, bubble.texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bubble.inside.picture); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }
  gl.bindTexture(gl.TEXTURE_2D, bubble.texture);
  gl.viewport(0, 0, side, side);
  const pop = (clock - bubble.popAt) / POP_SECONDS;
  set("uRes", "uniform2f", side, side); set("uT", "uniform1f", clock); set("uSeed", "uniform1f", bubble.seed); set("uPop", "uniform1f", pop > 0 && pop < 1 ? pop : 0);
  set("uStir", "uniform1f", bubble.stir); set("uPearl", "uniform1f", bubble.logo ? 1 : 0); set("uDim", "uniform1f", bubble.dim ? 1 : 0); set("uLean", "uniform2f", lean[0], -lean[1]);
  set("uMode", "uniform1i", bubble.mode); set("uFit", "uniform2f", ...(bubble.inside?.fit ?? [1, 1])); set("uWick", "uniform4f", ...(bubble.inside?.wick ?? [0, 0, 0, 0]));
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  bubble.flat.clearRect(0, 0, side, side);
  bubble.flat.drawImage(tool.canvas, 0, tool.canvas.height - side, side, side, 0, 0, side, side);
}

function drawSky() {
  if (!sky) return;
  const { canvas, program: { gl, set } } = sky;
  const [w, h] = [canvas.clientWidth, canvas.clientHeight];
  if (!w || !h) return;
  const sharp = Math.min(window.devicePixelRatio || 1, 1.5) * quality;
  const [W, H] = [Math.max(2, Math.round(w * sharp)), Math.max(2, Math.round(h * sharp))];
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  const page = document.documentElement; const far = Math.max(1, page.scrollHeight - window.innerHeight);
  const light = sky.glow()?.getBoundingClientRect();
  const margin = (w - (document.querySelector(".store-theme .portal-shell")?.clientWidth ?? w)) / 2;
  gl.viewport(0, 0, W, H);
  set("uRes", "uniform2f", W, H); set("uT", "uniform1f", clock); set("uScroll", "uniform1f", window.scrollY / h); set("uDone", "uniform1f", Math.min(1, Math.max(0, window.scrollY / far)));
  set("uPtr", "uniform2f", lean[0], -lean[1]); set("uTaper", "uniform1f", margin >= 90 ? Math.min(margin, 200) * sharp : 0);
  if (light && light.width) set("uGlow", "uniform3f", (light.left + light.width / 2) * sharp, (h - light.top - light.height / 2) * sharp, light.width / 2 * sharp); else set("uGlow", "uniform3f", 0, 0, 0);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

function drawAll(gap: number) {
  const ease = Math.min(1, gap * 4);
  lean = [lean[0] + (aim[0] - lean[0]) * ease, lean[1] + (aim[1] - lean[1]) * ease];
  drawSky();
  live.forEach((bubble) => { bubble.stir += ((bubble.hot ? 1 : 0) - bubble.stir) * ease; if (bubble.seen) drawBubble(bubble); });
}

// Moves only while the page can be seen and motion is welcome. A device that cannot keep up gets a softer picture first and then a still one. Touch screens draw 30 pictures a second to save battery.
function loop(time: number) {
  request = window.requestAnimationFrame(loop);
  const pace = window.matchMedia("(pointer: coarse)").matches ? 31 : 15;
  const gap = last ? time - last : 16;
  if (gap < pace) return;
  last = time;
  const seconds = Math.min(gap, 100) / 1000; clock += seconds;
  drawAll(seconds);
  slow = gap > pace + 26 && gap < 1000 ? slow + 1 : Math.max(0, slow - 0.3);
  if (slow <= 24) return;
  slow = 0;
  if (quality > 0.55) quality = Math.max(0.5, quality * 0.7); else { still = true; decide(); }
}
function decide() {
  const wanted = live.size > 0 || sky;
  const run = wanted && !document.hidden && !lessMotion().matches && !still && !clockHeld();
  if (run && !request) { last = 0; request = window.requestAnimationFrame(loop); }
  if (!run && request) { window.cancelAnimationFrame(request); request = 0; }
  if (!run && wanted && !document.hidden) refresh();
}
let refreshing = 0;
function refresh() { // one still picture, for when nothing moves
  if (request || refreshing) return;
  refreshing = window.requestAnimationFrame(() => { refreshing = 0; if (!request) drawAll(1); });
}
// Tests and pictures set window.__storeBubbleClock to a number of seconds and ask for a "storebubbles:draw" event: every frame is then the same on every computer.
type Held = { __storeBubbleClock?: number };
const clockHeld = () => typeof (window as Held).__storeBubbleClock === "number";
function drawHeld() { if (!clockHeld()) return; clock = (window as Held).__storeBubbleClock as number; drawAll(1); }

const onMove = (event: PointerEvent) => { aim = [event.clientX / window.innerWidth * 2 - 1, event.clientY / window.innerHeight * 2 - 1]; };
function listen() {
  if (listening) return;
  listening = true;
  window.addEventListener("pointermove", onMove, { passive: true });
  window.addEventListener("scroll", refresh, { passive: true });
  window.addEventListener("resize", refresh, { passive: true });
  window.addEventListener("storebubbles:draw", drawHeld);
  document.addEventListener("visibilitychange", decide);
  lessMotion().addEventListener("change", decide);
}
const watcher = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver((entries) => {
  for (const entry of entries) live.forEach((bubble) => { if (bubble.canvas === entry.target) bubble.seen = entry.isIntersecting; });
  refresh();
}, { rootMargin: "80px" });

// Null: this browser cannot draw it. onReady(true) means the photo is drawn inside the glass, so the page may hide the plain one.
export function startBubble(canvas: HTMLCanvasElement, { url, logo = false, seed, dim = false, onReady }: BubbleOptions): Bubble | null {
  const flat = canvas.getContext("2d");
  if (!flat || !getBrush()) return null;
  const bubble: Live = { canvas, flat, seen: !watcher, inside: null, mode: url ? 3 : 0, texture: null, seed, dim, logo, popAt: -99, stir: 0, hot: false };
  let gone = false;
  live.add(bubble); listen(); watcher?.observe(canvas); decide();
  if (url) void readPicture(url, logo).then((inside) => { if (gone) return; if (inside) { bubble.inside = inside; bubble.mode = inside.mode; } drawBubble(bubble); onReady(Boolean(inside)); refresh(); });
  else queueMicrotask(() => { if (!gone) onReady(true); });
  const host = canvas.closest("button") ?? canvas;
  const [warm, cool] = [() => { bubble.hot = true; }, () => { bubble.hot = false; }];
  host.addEventListener("pointerenter", warm); host.addEventListener("pointerleave", cool);
  return {
    pop() { if (request || clockHeld()) bubble.popAt = clock; },
    stop() {
      gone = true; live.delete(bubble); watcher?.unobserve(canvas); host.removeEventListener("pointerenter", warm); host.removeEventListener("pointerleave", cool);
      if (bubble.texture && brush) brush.program.gl.deleteTexture(bubble.texture);
      decide();
    },
  };
}

export function startSky(canvas: HTMLCanvasElement, glow: () => Element | null): (() => void) | null {
  const program = makeProgram(canvas, skyShader, false);
  if (!program) return null;
  const mine: Sky = { canvas, program, glow };
  sky = mine; listen(); decide();
  return () => { if (sky === mine) sky = null; decide(); };
}
