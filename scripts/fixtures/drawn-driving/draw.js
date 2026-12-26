// Everything on the ground is drawn here, once, in strips. The sun is low in the north-west, so every shadow falls down and to the right.
export const SUN = { x: .82, y: .95 };
let seed = 7; export const seeded = () => seed; export const reseed = (n) => { seed = n; }; export const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
export const between = (a, b) => a + rnd() * (b - a);
export const sheet = (w, h, scale = 1) => { const c = document.createElement("canvas"); c.width = Math.ceil(w * scale); c.height = Math.ceil(h * scale); const x = c.getContext("2d"); x.scale(scale, scale); return [c, x]; };

// Smooth noise that repeats every `size` pixels.
export function noise(size, cells, octaves) {
  const out = new Float32Array(size * size); let amp = 1, sum = 0;
  for (let o = 0; o < octaves; o++) {
    const n = cells << o, g = Float32Array.from({ length: n * n }, rnd);
    for (let y = 0; y < size; y++) { const fy = y / size * n, y0 = fy | 0, ty = fy - y0, sy = ty * ty * (3 - 2 * ty), y1 = (y0 + 1) % n;
      for (let x = 0; x < size; x++) { const fx = x / size * n, x0 = fx | 0, tx = fx - x0, sx = tx * tx * (3 - 2 * tx), x1 = (x0 + 1) % n;
        const a = g[y0 * n + x0], b = g[y0 * n + x1], c = g[y1 * n + x0], d = g[y1 * n + x1];
        out[y * size + x] += amp * (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy); } }
    sum += amp; amp *= .5;
  }
  return out.map((v) => v / sum);
}
export function tile(size, paint) { const [c, x] = sheet(size, size); const im = x.createImageData(size, size); paint(im.data); x.putImageData(im, 0, 0); return [c, x]; }
export function around(x, size, draw) { for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) { x.save(); x.translate(dx, dy); draw(x); x.restore(); } }

export function makeTextures() {
  const N = 512, big = noise(N, 3, 5), fine = noise(N, 32, 3);
  const [asphalt, ax] = tile(N, (d) => { for (let i = 0; i < N * N; i++) { const v = (big[i] - .5) * 26 + (rnd() - .5) * 30 + (rnd() < .035 ? 34 : 0) - (rnd() < .05 ? 26 : 0); d[i * 4] = 96 + v; d[i * 4 + 1] = 91 + v; d[i * 4 + 2] = 88 + v * .95; d[i * 4 + 3] = 255; } });
  ax.lineCap = "round"; // hairline cracks
  for (let k = 0; k < 3; k++) { let px = rnd() * N, py = rnd() * N, a = rnd() * 6.3; const pts = [[px, py]]; for (let i = 0; i < 26; i++) { a += between(-.6, .6); px += Math.cos(a) * 9; py += Math.sin(a) * 9; pts.push([px, py]); } around(ax, N, (c) => { c.beginPath(); pts.forEach((p, i) => c[i ? "lineTo" : "moveTo"](...p)); c.strokeStyle = "rgba(30,26,26,.34)"; c.lineWidth = 1.1; c.stroke(); }); }
  const [road] = tile(N, (d) => { for (let i = 0; i < N * N; i++) { const v = (big[i] - .5) * 14 + (rnd() - .5) * 22 + (rnd() < .03 ? 24 : 0); d[i * 4] = 78 + v; d[i * 4 + 1] = 75 + v; d[i * 4 + 2] = 76 + v; d[i * 4 + 3] = 255; } });
  const [stone] = tile(N, (d) => { for (let i = 0; i < N * N; i++) { const v = (big[i] - .5) * 22 + (fine[i] - .5) * 14 + (rnd() - .5) * 13; d[i * 4] = 219 + v; d[i * 4 + 1] = 208 + v; d[i * 4 + 2] = 190 + v; d[i * 4 + 3] = 255; } });
  const [grass, gx] = tile(N, (d) => { for (let i = 0; i < N * N; i++) { const v = (big[i] - .5) * 34; d[i * 4] = 96 + v; d[i * 4 + 1] = 107 + v; d[i * 4 + 2] = 62 + v * .6; d[i * 4 + 3] = 255; } });
  for (let i = 0; i < 9000; i++) { const x = rnd() * N, y = rnd() * N, l = between(4, 9), a = between(-2.2, -.9), t = big[(y | 0) * N + (x | 0)] + between(-.16, .16); gx.strokeStyle = `hsla(${between(62, 86)},${between(20, 34)}%,${22 + t * 34}%,.7)`; gx.lineWidth = between(.8, 1.5); gx.beginPath(); gx.moveTo(x, y); gx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); gx.stroke(); }
  const [wear] = tile(N, (d) => { for (let i = 0; i < N * N; i++) { const v = fine[i] * .55 + big[i] * .45 + (rnd() - .5) * .2; d[i * 4 + 3] = 255 * Math.min(1, Math.max(0, (.69 - v) * 13)) * between(.86, 1); } }); // solid where paint is left
  return { asphalt, road, stone, grass, wear };
}

// A blurred shape in every browser (Safari has no canvas blur): draw it far off the page and keep only its shadow.
export function blurred(x, blur, color, draw) { const t = x.getTransform(), far = 20000; x.save(); x.shadowColor = color; x.shadowBlur = blur * 2 * t.a; x.shadowOffsetX = far; x.fillStyle = x.strokeStyle = "#000"; x.translate(-far / t.a, 0); draw(x); x.restore(); }
export function softShadow(x, blur, draw, alpha = .42) { x.save(); x.globalAlpha = alpha; blurred(x, blur, "#1b1626", draw); x.restore(); }

export function cone(x, cx, cy, s = 1) {
  softShadow(x, 1.6, (c) => { c.beginPath(); c.moveTo(cx - 9 * s, cy + 7 * s); c.lineTo(cx + 9 * s, cy - 7 * s); c.lineTo(cx + 62 * s * SUN.x, cy + 62 * s * SUN.y); c.fill(); c.fillRect(cx - 12 * s, cy - 12 * s, 28 * s, 28 * s); }, .5);
  x.save(); x.translate(cx, cy); x.scale(s, s); x.rotate(.2);
  x.fillStyle = "#2b2624"; x.beginPath(); x.roundRect(-14, -14, 28, 28, 4); x.fill();
  for (const [r, a, b] of [[11.5, "#f2641e", "#b9380c"], [8.6, "#fff7ea", "#c9bdb0"], [6.2, "#f2641e", "#b9380c"], [3.2, "#ff8b45", "#d24a12"]]) { const g = x.createLinearGradient(-r, -r, r, r); g.addColorStop(.2, a); g.addColorStop(1, b); x.fillStyle = g; x.beginPath(); x.arc(0, 0, r, 0, 7); x.fill(); }
  x.fillStyle = "#3a1206"; x.beginPath(); x.arc(0, 0, 1.4, 0, 7); x.fill(); x.restore();
}

// A tree from above: its shadow goes on the ground, the leaves go over the car.
export function treeShape(r) { return Array.from({ length: 34 }, () => { const a = rnd() * 6.3, d = Math.sqrt(rnd()) * r * .72; return [Math.cos(a) * d, Math.sin(a) * d, between(.22, .4) * r]; }); }
export function treeShadow(x, t) { softShadow(x, 7, (c) => { c.beginPath(); for (const [a, b, r] of t.shape) { c.moveTo(t.x + a + t.r * 1.05 + r, t.y + b + t.r * 1.2); c.arc(t.x + a + t.r * 1.05, t.y + b + t.r * 1.2, r, 0, 7); } c.fill(); c.lineWidth = t.r * .16; c.beginPath(); c.moveTo(t.x, t.y); c.lineTo(t.x + t.r, t.y + t.r * 1.15); c.stroke(); }, .4); }
export function treeTop(x, t) {
  const [h, s] = t.hue; x.save(); x.translate(t.x, t.y);
  x.fillStyle = `hsl(${h},${s}%,15%)`; x.beginPath(); for (const [a, b, r] of t.shape) { x.moveTo(a + r, b); x.arc(a, b, r, 0, 7); } x.fill();
  const leaves = t.r * t.r * .3 | 0;
  for (let i = 0; i < leaves; i++) { const [a, b, r] = t.shape[rnd() * t.shape.length | 0], an = rnd() * 6.3, d = Math.sqrt(rnd()) * r, lx = a + Math.cos(an) * d, ly = b + Math.sin(an) * d; const lit = .5 - (Math.cos(an) * d + Math.sin(an) * d) / r * .32 - (a + b) / t.r * .2 + between(-.14, .14); x.fillStyle = `hsl(${h + between(-8, 10) + lit * 6},${s + between(-6, 10)}%,${14 + Math.min(1, Math.max(0, lit)) * (i / leaves * .55 + .45) * 44}%)`; x.beginPath(); x.ellipse(lx, ly, between(2, 4.2), between(1.1, 2.2), rnd() * 6.3, 0, 7); x.fill(); }
  x.restore();
}

export function gull(x, cx, cy, a, s = 1) { // standing on the ground, looking at angle a
  softShadow(x, 1.5, (c) => { c.save(); c.translate(cx + 13 * s, cy + 15 * s); c.rotate(a); c.beginPath(); c.ellipse(0, 0, 6 * s, 14 * s, 0, 0, 7); c.fill(); c.restore(); }, .5);
  x.save(); x.translate(cx, cy); x.rotate(a); x.scale(s, s);
  x.fillStyle = "#fbfaf6"; x.beginPath(); x.moveTo(-3, -17); x.lineTo(3, -17); x.lineTo(4, -8); x.lineTo(-4, -8); x.fill(); x.beginPath(); x.ellipse(0, 0, 6.4, 12, 0, 0, 7); x.fill();
  for (const k of [-1, 1]) { const g = x.createLinearGradient(0, 8, 0, -18); g.addColorStop(0, "#c3cad0"); g.addColorStop(.62, "#98a2ab"); g.addColorStop(.7, "#26262a"); x.fillStyle = g; x.beginPath(); x.moveTo(k * 1.2, 8); x.quadraticCurveTo(k * 8.6, 5, k * 6.4, -7); x.lineTo(k * 2.2, -19); x.quadraticCurveTo(k * .4, -4, k * 1.2, 8); x.fill(); }
  x.fillStyle = "#fff"; x.beginPath(); x.arc(0, 13, 4.8, 0, 7); x.fill(); x.fillStyle = "#f0b323"; x.beginPath(); x.moveTo(-1.6, 17); x.lineTo(0, 23); x.lineTo(1.6, 17); x.fill(); x.restore();
}
// Somebody's rubber: the round marks every empty lot has.
export function skids(x, cx, cy, r, from, to, gap = 19) { x.save(); x.lineCap = "butt"; for (const k of [0, gap]) for (let i = 0; i < 26; i++) { const o = between(-3, 3), a = from + rnd() * .5, b = to - rnd() * 1.1; x.strokeStyle = `rgba(24,20,24,${between(.03, .11)})`; x.lineWidth = between(1, 5); x.beginPath(); x.ellipse(cx, cy, r + k + o, (r + k + o) * .93, .3, a, b); x.stroke(); } x.restore(); }

export function lamp(x, cx, cy) {
  softShadow(x, 2, (c) => { c.lineWidth = 7; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + 250 * SUN.x, cy + 250 * SUN.y); c.stroke(); c.save(); c.translate(cx + 250 * SUN.x, cy + 250 * SUN.y); c.fillRect(-34, -9, 68, 18); c.restore(); }, .4);
  x.fillStyle = "#b8b1a4"; x.beginPath(); x.arc(cx, cy, 17, 0, 7); x.fill(); x.fillStyle = "#8f897f"; x.beginPath(); x.arc(cx + 1, cy + 1, 12, 0, 7); x.fill();
  x.fillStyle = "#3a3a3c"; x.beginPath(); x.arc(cx, cy, 6, 0, 7); x.fill(); x.fillStyle = "#6d6e72"; x.beginPath(); x.arc(cx - 1.4, cy - 1.4, 3, 0, 7); x.fill();
}

// A small hatchback seen from above. It points down the page; (0,0) is its middle. 62 wide, 136 long.
export function carShape(c) { c.beginPath(); c.moveTo(-22, -66); c.bezierCurveTo(-29, -65, -31, -58, -31, -46); c.lineTo(-30, 34); c.bezierCurveTo(-30, 52, -26, 65, -14, 67.5); c.bezierCurveTo(-6, 69, 6, 69, 14, 67.5); c.bezierCurveTo(26, 65, 30, 52, 30, 34); c.lineTo(31, -46); c.bezierCurveTo(31, -58, 29, -65, 22, -66); c.bezierCurveTo(8, -68, -8, -68, -22, -66); c.closePath(); }
export function wheels(c, turn = 0) { c.fillStyle = "#17161a"; for (const [wx, wy, t] of [[-28, 40, turn], [28, 40, turn], [-29, -40, 0], [29, -40, 0]]) { c.save(); c.translate(wx, wy); c.rotate(t); c.beginPath(); c.roundRect(-5.5, -12, 11, 24, 3.5); c.fill(); c.restore(); } }
export function carBody(c, hue, { school = false } = {}) {
  const [h, s, l] = hue, tone = (d, a = 1) => `hsla(${h},${s}%,${l + d}%,${a})`;
  let g = c.createLinearGradient(-31, 0, 31, 0); g.addColorStop(0, tone(9)); g.addColorStop(.12, tone(3)); g.addColorStop(.5, tone(0)); g.addColorStop(.88, tone(-9)); g.addColorStop(1, tone(-22)); c.fillStyle = g; carShape(c); c.fill();
  c.save(); carShape(c); c.clip();
  g = c.createLinearGradient(0, 28, 0, 70); g.addColorStop(0, tone(-4, 0)); g.addColorStop(.35, tone(10, .55)); g.addColorStop(1, tone(-18, .8)); c.fillStyle = g; c.fillRect(-32, 28, 64, 42); // hood
  g = c.createLinearGradient(0, -68, 0, -52); g.addColorStop(0, tone(-24)); g.addColorStop(1, tone(-6, 0)); c.fillStyle = g; c.fillRect(-32, -70, 64, 20);
  c.strokeStyle = tone(-20, .7); c.lineWidth = 1; for (const k of [-1, 1]) { c.beginPath(); c.moveTo(k * 23, 32); c.bezierCurveTo(k * 22, 46, k * 18, 56, k * 12, 62); c.stroke(); } c.beginPath(); c.moveTo(-26, 58); c.quadraticCurveTo(0, 66, 26, 58); c.stroke();
  c.restore();
  // glass, one piece under the roof
  c.beginPath(); c.moveTo(-23, 32); c.quadraticCurveTo(0, 40, 23, 32); c.lineTo(26.5, 10); c.lineTo(26, -38); c.lineTo(21, -57); c.quadraticCurveTo(0, -61, -21, -57); c.lineTo(-26, -38); c.lineTo(-26.5, 10); c.closePath();
  g = c.createLinearGradient(-26, -50, 26, 40); g.addColorStop(0, "#3c4a57"); g.addColorStop(.45, "#141a22"); g.addColorStop(1, "#232c37"); c.fillStyle = g; c.fill();
  c.save(); c.clip(); c.fillStyle = "rgba(214,232,244,.30)"; c.beginPath(); c.moveTo(-23, 40); c.lineTo(-10, 40); c.lineTo(3, 12); c.lineTo(-13, 12); c.fill(); c.fillStyle = "rgba(214,232,244,.16)"; c.beginPath(); c.moveTo(-5, 40); c.lineTo(0, 40); c.lineTo(12, 12); c.lineTo(7, 12); c.fill(); c.restore();
  // roof
  c.save(); c.shadowColor = "rgba(0,0,0,.4)"; c.shadowBlur = 3; c.shadowOffsetY = 1; c.beginPath(); c.moveTo(-20, 14); c.quadraticCurveTo(0, 19, 20, 14); c.lineTo(21.5, -40); c.quadraticCurveTo(0, -47, -21.5, -40); c.closePath();
  g = c.createLinearGradient(-22, -44, 22, 20); g.addColorStop(0, tone(17)); g.addColorStop(.4, tone(5)); g.addColorStop(1, tone(-8)); c.fillStyle = g; c.fill(); c.restore();
  c.fillStyle = tone(-3); for (const k of [-1, 1]) c.fillRect(k * 24 - 2.6, -13, 5.2, 3.4); // door posts
  for (const k of [-1, 1]) { c.save(); c.translate(k * 32.5, 22); c.rotate(k * -.25); c.fillStyle = tone(k < 0 ? 8 : -14); c.beginPath(); c.roundRect(-4.5, -3.2, 9, 6.4, 2.6); c.fill(); c.restore(); }
  c.strokeStyle = "rgba(255,255,255,.42)"; c.lineWidth = 1.2; c.beginPath(); c.moveTo(-29.4, -44); c.lineTo(-28.6, 34); c.quadraticCurveTo(-28, 52, -20, 61); c.stroke();
  for (const k of [-1, 1]) { c.save(); c.translate(k * 20.5, 61); c.rotate(k * -.62); g = c.createLinearGradient(-6, 0, 6, 0); g.addColorStop(0, "#fff"); g.addColorStop(1, "#c4d2da"); c.fillStyle = g; c.beginPath(); c.ellipse(0, 0, 7, 3.4, 0, 0, 7); c.fill(); c.restore(); c.fillStyle = "#a11616"; c.beginPath(); c.roundRect(k * 21 - 6.5, -66.6, 13, 4.2, 2); c.fill(); }
  if (school) { c.save(); c.shadowColor = "rgba(20,10,20,.55)"; c.shadowBlur = 4; c.shadowOffsetX = 3; c.shadowOffsetY = 4; c.fillStyle = "#f6bd2b"; c.beginPath(); c.roundRect(-19, -23, 38, 17, 3); c.fill(); c.restore(); c.fillStyle = "#23211e"; c.font = "900 8px Overpass"; c.textAlign = "center"; c.fillText("STUDENT", 0, -11.5); }
}
export function carShadow(c, angle, k = 1) { blurred(c, 3, "#1b1626", (c) => { for (let i = 0; i <= 8; i++) { c.save(); c.translate(i * 3.6 * SUN.x * k, i * 3.6 * SUN.y * k); c.rotate(angle); carShape(c); c.globalAlpha = i === 8 ? .5 : .16; c.fill(); c.restore(); } }); }
export function parked(x, cx, cy, angle, hue, s = 1) { x.save(); x.translate(cx, cy); x.scale(s, s); carShadow(x, angle); x.rotate(angle); wheels(x); carBody(x, hue); x.restore(); }
