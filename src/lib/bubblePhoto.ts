// How a product photo goes into its glass bubble. Pure arithmetic on raw pixels, so it is easy to test; the drawing is in src/components/store/bubbles.
import { cutOutBackground, visibleBox, type Pixels } from "./logoCutout.ts";

export type Box = { left: number; top: number; right: number; bottom: number };
// "float": the product alone hangs inside the glass (a photo on a plain background, or an already see-through picture). "fill": the whole photo fills the bubble.
export type PhotoPlan = { mode: "float"; box: Box } | { mode: "fill" };

// A product shot on white usually stands in its own soft shadow. Cut out as it is, that shadow becomes a pale patch with an edge. Here the grey next to the removed background turns into
// real see-through shadow. A white or grey product would melt the same way, so when too much would go, everything is put back.
export function softenShadow(img: Pixels, most = 0.3): boolean {
  const { width: w, height: h, data: d } = img;
  const before = new Uint8ClampedArray(d);
  const isShadow = (i: number) => { const [r, g, b] = [d[i], d[i + 1], d[i + 2]]; return Math.max(r, g, b) - Math.min(r, g, b) < 16 && Math.min(r, g, b) > 110; };
  const near = (i: number, j: number) => Math.max(Math.abs(before[i] - before[j]), Math.abs(before[i + 1] - before[j + 1]), Math.abs(before[i + 2] - before[j + 2])) <= 9; // a shadow fades; a product starts with a step
  const state = new Uint8Array(w * h); // 1 = already empty, 2 = shadow
  const todo: number[] = [];
  let solid = 0;
  for (let p = 0; p < state.length; p += 1) { if (d[p * 4 + 3] < 8) { state[p] = 1; todo.push(p); } else solid += 1; }
  let turned = 0;
  while (todo.length) {
    const p = todo.pop() as number; const x = p % w;
    for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < state.length && !state[q] && isShadow(q * 4) && (state[p] === 1 || near(p * 4, q * 4))) { state[q] = 2; turned += 1; todo.push(q); }
  }
  for (let p = 0; p < state.length; p += 1) if (state[p] === 2) {
    const i = p * 4; const dark = 1 - (d[i] + d[i + 1] + d[i + 2]) / 765;
    d[i + 3] = Math.round(Math.min(1, dark * 1.1) * d[i + 3]); d[i] = 70; d[i + 1] = 28; d[i + 2] = 44; // a warm dark, like the page's own shadows
  }
  if (turned <= solid * most) return true;
  d.set(before);
  return false;
}

// Decides for one photo and, when it can float, removes its plain background in place. Anything doubtful fills the bubble instead: a normal photo always looks right that way.
export function planPhoto(img: Pixels): PhotoPlan {
  const { width: w, height: h, data } = img;
  const before = new Uint8ClampedArray(data);
  const cut = cutOutBackground(img);
  const giveUp = (): PhotoPlan => { data.set(before); return { mode: "fill" }; };
  if (!cut.ok && cut.reason !== "already-transparent") return giveUp();
  if (cut.ok) softenShadow(img);
  const box = visibleBox(img, 40);
  if (!box) return giveUp();
  const [bw, bh] = [box.right - box.left, box.bottom - box.top];
  if (bw < w * 0.12 || bh < h * 0.12) return giveUp(); // a speck
  if (cut.ok && (box.left <= 1 || box.top <= 1 || box.right >= w - 1 || box.bottom >= h - 1)) return giveUp(); // the product runs out of the photo: floating it would show a straight cut
  let solid = 0;
  for (let y = box.top; y < box.bottom; y += 1) for (let x = box.left; x < box.right; x += 1) if (data[(y * w + x) * 4 + 3] > 127) solid += 1;
  if (solid < bw * bh * 0.38) return giveUp(); // a white candle on white: too much of the product went with the background
  return { mode: "float", box };
}

// Half the width and height of the picture inside a bubble of radius 1. Floating: its corners stay inside the glass. Filling: it covers the whole bubble.
export function fitInBubble(width: number, height: number, mode: PhotoPlan["mode"], reach = 0.84): [number, number] {
  if (!(width > 0) || !(height > 0)) return [1, 1];
  const long = mode === "float" ? Math.hypot(width, height) / reach : Math.min(width, height);
  return [width / long, height / long];
}

// Where the candle flame of a logo is, as shares of the picture (0 to 1, y counted from the BOTTOM): the middle of its foot, half its width and its height. Null when there is no clear flame.
// A flame is one patch of solid yellow to orange that is taller than it is wide and is not most of the logo.
export function findFlame(img: Pixels): { x: number; y: number; half: number; tall: number } | null {
  const { width: w, height: h, data: d } = img;
  if (w < 8 || h < 8 || d.length !== w * h * 4) return null;
  const hot = new Uint8Array(w * h);
  for (let i = 0; i < hot.length; i += 1) {
    const [r, g, b, a] = [d[i * 4], d[i * 4 + 1], d[i * 4 + 2], d[i * 4 + 3]];
    if (a > 200 && r > 200 && g > 110 && g < 235 && b < 90 && r - b > 130 && r >= g) hot[i] = 1;
  }
  let best: { left: number; right: number; top: number; bottom: number; count: number } | null = null;
  for (let start = 0; start < hot.length; start += 1) {
    if (hot[start] !== 1) continue;
    const patch = { left: w, right: -1, top: h, bottom: -1, count: 0 };
    const todo = [start]; hot[start] = 2;
    while (todo.length) {
      const p = todo.pop() as number; const x = p % w; const y = (p - x) / w;
      patch.left = Math.min(patch.left, x); patch.right = Math.max(patch.right, x); patch.top = Math.min(patch.top, y); patch.bottom = Math.max(patch.bottom, y); patch.count += 1;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < hot.length && hot[q] === 1) { hot[q] = 2; todo.push(q); }
    }
    if (!best || patch.count > best.count) best = patch;
  }
  if (!best || best.count < w * h * 0.001) return null;
  const [wide, tall] = [best.right - best.left + 1, best.bottom - best.top + 1];
  if (tall < wide * 1.05 || tall > h * 0.6 || wide > w * 0.5) return null;
  return { x: (best.left + wide / 2) / w, y: 1 - (best.bottom + 1) / h, half: wide / 2 / w, tall: tall / h };
}

// Every bubble moves in its own way, and always the same way for the same product.
export const bubbleSeed = (id: string): number => [...id].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 9973, 7) / 9973;
