import { around, between, carBody, carShadow, cone, gull, lamp, makeTextures, parked, reseed, rnd, seeded, sheet, skids, softShadow, treeShadow, treeShape, treeTop, wheels } from "./draw.js";
const $ = (q, r = document) => r.querySelector(q), $$ = (q) => [...document.querySelectorAll(`#world ${q}`)]; // only our own: other things on the page have sections too
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const PARK = 232; // how far the two parked cars stand from the middle of the free space
let T, route, pose = { s: 0, turn: 0 };

// A smooth line through all the points.
function spline(p) { const out = []; for (let i = 0; i < p.length - 1; i++) { const a = p[i - 1] ?? p[i], b = p[i], c = p[i + 1], d = p[i + 2] ?? c; for (let k = 0; k < 24; k++) { const t = k / 24, u = t * t, v = u * t; out.push([0, 1].map((j) => .5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * u + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * v))); } } out.push(p.at(-1)); return out; }
function measure(points) { let s = 0; const at = [0]; for (let i = 1; i < points.length; i++) at.push(s += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1])); const where = (d) => { let lo = 0, hi = at.length - 1; d = Math.max(0, Math.min(s, d)); while (hi - lo > 1) { const m = lo + hi >> 1; at[m] > d ? hi = m : lo = m; } const f = (d - at[lo]) / (at[hi] - at[lo] || 1), a = points[lo], b = points[hi]; return { x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, angle: Math.atan2(b[1] - a[1], b[0] - a[0]), i: lo, facing: a.length > 2 ? a[2] + Math.atan2(Math.sin(b[2] - a[2]), Math.cos(b[2] - a[2])) * f : 0, way: b[3] }; }; return { points, length: s, where, at }; }
const strokePath = (x, pts) => { x.beginPath(); pts.forEach((p, i) => x[i ? "lineTo" : "moveTo"](p[0], p[1])); };

function build() {
  reseed(11); const world = $("#world"), W = world.clientWidth, phone = W <= 760, H = world.offsetHeight, S = phone ? .52 : Math.min(1.12, W / 1280); // S: size of the car and the road
  const RW = 196 * S, spots = [], secs = $$("section").map((el) => ({ el, y: el.offsetTop, h: el.offsetHeight, ground: el.dataset.ground })), by = (q) => secs.find((s) => s.el.matches(q));
  let ring = null;
  for (const s of secs) {
    const n = (phone ? s.el.dataset.phone : s.el.dataset.way).replace("M", "").trim().split(/\s+/).map(Number);
    for (let i = 0; i < n.length; i += 2) spots.push([n[i] * W, s.y + n[i + 1] * s.h]);
    if (s.el.dataset.ring) { const R = phone ? 88 : Math.min(205, W * .16), cx = W * (phone ? .5 : .44), cy = s.y + (phone ? 300 : s.h * .5); ring = { cx, cy, R }; for (let a = -2.25; a > -2.25 - 6.28 - 2.0; a -= .3) spots.push([cx + Math.cos(a) * R, cy + Math.sin(a) * R]); if (phone) spots.push([W * .3, s.y + 455], [W * .13, s.y + 540], [W * .13, s.y + 720]); else spots.push([W * .56, cy + R + 130]); }
  }
  const way = measure(spline(spots)), pk0 = secs.find((s) => s.el.matches(".parking")), slot = { y: pk0.y + pk0.h * (phone ? .68 : .52), off: RW * .5 + 50 * S };
  const lot = secs.filter((s) => s.ground === "lot"), street = secs.filter((s) => s.ground !== "lot"), y0 = street[0].y, y1 = street.at(-1).y + street.at(-1).h;
  // The car keeps to the right-hand lane (left on the page when it drives down), and pulls into the free space.
  let lane = 0;
  const drive = way.points.map((p, i) => { const inRing = ring && Math.hypot(p[0] - ring.cx, p[1] - ring.cy) < ring.R + RW * .7, want = p[1] > y0 - 60 && p[1] < y1 - 60 && !inRing ? RW * .235 : 0; lane += (want - lane) * .11; const a = way.points[Math.max(0, i - 1)], b = way.points[Math.min(way.points.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [p[0] - (b[1] - a[1]) / l * lane, p[1] + (b[0] - a[0]) / l * lane]; });
  // Parallel parking the way it is taught: past the free space, stop next to the car in front, back in, straighten. Out again the same way, forwards.
  const lay = measure(drive), D = PARK * S, axle = 48 * S, stop = slot.y + D, roadX = way.where(way.at[way.points.findIndex((p) => p[1] > slot.y)]).x, k0 = drive.findIndex((p) => p[1] > stop), laneX = lay.where(lay.at[k0]).x, slotX = roadX - slot.off;
  const facing = (s) => { const a = lay.where(s - 40 * S), b = lay.where(s + 40 * S); return Math.atan2(b.y - a.y, b.x - a.x) - Math.PI / 2; };
  const onRoad = drive.map((p, i) => [p[0], p[1], facing(lay.at[i]), 1]);
  const swing = Array.from({ length: 61 }, (_, i) => { const u = i / 60, turn = Math.atan((laneX - slotX) * 6 * u * (1 - u) / D); return [slotX + (laneX - slotX) * u * u * (3 - 2 * u) + Math.sin(turn) * axle, slot.y - axle + D * u + Math.cos(turn) * axle, -turn]; });
  const before = onRoad.slice(0, k0), after = onRoad.slice(k0);
  route = measure([...before, ...swing.toReversed().map((p) => [...p, -1]), ...swing.map((p) => [...p, 1]), ...after]); route.S = S;
  const inAt = route.at[before.length], slotAt = route.at[before.length + 60], outAt = route.at[before.length + 122], y2 = slot.y - 330 * S, y3 = slot.y + 520 * S; // reading line to place on the route, while parking
  const enter = route.at[before.findIndex((p) => p[1] > y2)], leave = route.at[before.length + 122 + after.findIndex((p) => p[1] > y3)];
  route.park = { from: y2, to: y3, steps: [[0, enter], [.32, inAt], [.62, slotAt], [.76, slotAt], [.92, outAt], [1, leave]] };
  const road = way.points.filter((p) => p[1] > y0 - 30 && p[1] < y1 + 30);
  const pat = (x, t) => { const p = x.createPattern(t, "repeat"); if (phone) p.setTransform(new DOMMatrix().scale(.62)); return p; };

  // ---- things that stand around
  const trees = [], cones = [], cars = [], lamps = [], green = [84, 26], gold = [43, 58], rust = [20, 56];
  const tree = (x, y, r, hue = green) => trees.push({ x, y, r, hue, shape: treeShape(r) });
  const top = secs[0], c1 = by(".lot1"), st = by(".street"), pk = by(".parking"), rd = by(".round"), lk = by(".lake"), pr = by("#prices"), bk = by("#call"), ine = by("#ines");
  const near = (y) => { let best = way.points[0]; for (const p of way.points) if (Math.abs(p[1] - y) < Math.abs(best[1] - y)) best = p; return best; };
  if (phone) {
    for (const f of [.14, .34, .54, .74]) { const p = [W * .14, c1.y + c1.h * f]; cones.push([p[0], p[1], .6]); }
    lamps.push([W * .94, top.y + top.h * .60]); tree(W * .97, st.y + 440, 62, gold); tree(W * .98, st.y + 40, 44); tree(W * .97, pk.y + 560, 66); tree(ring.cx, ring.cy, 34, gold); tree(W * .06, rd.y + 330, 58); tree(W * .95, rd.y + 80, 60, rust); tree(W * .97, rd.y + 480, 46);
    cars.push([slotX, slot.y - PARK * S, .02, [207, 42, 46]], [slotX, slot.y + PARK * S, -.02, [6, 62, 42]]);
  } else {
    for (const f of [.125, .35, .575, .80]) cones.push([W * .72, c1.y + c1.h * f, 1.25 * S]);
    cones.push([W * .955, c1.y + c1.h * .3, 1.25 * S]); lamps.push([W * .5, c1.y + 60]);
    tree(W * .40, st.y + 70, 92, gold); tree(W * .985, st.y + 330, 130); tree(W * .84, st.y + 640, 84, gold); tree(W * .02, st.y + 760, 110); tree(W * .06, pk.y + 420, 74, gold); tree(W * .97, pk.y + 90, 80); tree(W * .56, pk.y + 760, 96);
    tree(ring.cx, ring.cy, 62, gold); tree(W * .05, rd.y + 220, 120); tree(W * .13, rd.y + 120, 74, rust); tree(W * .10, rd.y + 640, 96); tree(W * .2, rd.y + 860, 120, gold); tree(W * .93, rd.y + 110, 130); tree(W * .82, rd.y + 60, 76, gold); tree(W * .97, rd.y + 760, 110); tree(W * .84, rd.y + 880, 72, rust);
    tree(W * .04, lk.y + 180, 90); tree(W * .3, lk.y + 90, 60, gold); tree(W * .02, lk.y + 800, 130, rust); tree(W * .2, lk.y + 880, 84);
    cars.push([slotX, slot.y - PARK * S, .03, [207, 42, 46]], [slotX + 2, slot.y + PARK * S, -.03, [6, 62, 42]]);
    cars.push([W * .955, pr.y + 250, .02, [40, 14, 78]]);
  }
  const shore = (y) => W * (phone ? .92 : .70) + Math.sin(y * .011) * 16 * S + Math.sin(y * .031 + 2) * 7 + Math.sin(y * .0041) * 26 * S + (Math.max(0, 1 - (y - lk.y) / (phone ? 560 : 420)) ** 1.6 + Math.max(0, 1 - (lk.y + lk.h - y) / 420) ** 1.6) * W * .36;

  const gulls = phone ? [[W * .86, top.y + top.h * .78, 2.2, .8], [W * .93, top.y + top.h * .82, 1.2, .8], [W * .85, bk.y + 120, -2, .8]] : [[W * .60, top.y + top.h * .80, 1.9, 1.25], [W * .635, top.y + top.h * .86, .6, 1.25], [W * .57, top.y + top.h * .90, -2.3, 1.25], [W * .40, c1.y + 180, 1.2, 1.2], [W * .60, bk.y + 210, -1.8, 1.25], [W * .93, bk.y + 520, 2.6, 1.25], [W * .72, ine.y + 90, .4, 1.2]];
  const paintLayer = (x) => { // everything painted on the ground, gets worn afterwards
    x.strokeStyle = x.fillStyle = "#f4efe2"; const lw = 6.5 * S;
    x.lineWidth = lw; // hero bays, on the right
    const b = 118 * S, bx0 = phone ? W * .5 - b * 1.5 : W * .80 - b * 1.5, by0 = top.y + top.h * (phone ? .70 : .54) - 100 * S; for (let i = 0; i < (phone ? 4 : 5); i++) { x.beginPath(); x.moveTo(bx0 + i * b, by0); x.lineTo(bx0 + i * b, by0 + 196 * S); x.stroke(); } x.beginPath(); x.moveTo(bx0, by0); x.lineTo(bx0 + (phone ? 3 : 4) * b, by0); x.stroke();
    if (!phone) for (let i = 0; i < 5; i++) { x.beginPath(); x.moveTo(bx0 + i * b, by0); x.lineTo(bx0 + i * b, by0 - 196 * S); x.stroke(); }
    const li = $$(".bays li"), wr = world.getBoundingClientRect(); li.forEach((e, i) => { const r = e.getBoundingClientRect(), l = r.left - wr.left, t = r.top - wr.top; x.beginPath(); x.moveTo(l, t + r.height - 12); x.lineTo(l, t); x.lineTo(l + r.width, t); if (phone || i === 2) x.lineTo(l + r.width, t + r.height - 12); x.stroke(); });
    { const f = route.points.at(-1), a = 62 * S; x.beginPath(); for (const k of phone ? [-1, 1] : [-3, -1, 1, 3]) { x.moveTo(f[0] + k * a, f[1] - 98 * S); x.lineTo(f[0] + k * a, f[1] + 98 * S); } x.moveTo(f[0] - (phone ? 1 : 3) * a, f[1] + 98 * S); x.lineTo(f[0] + (phone ? 1 : 3) * a, f[1] + 98 * S); x.stroke(); }
    const bay = $(".reserved"), e = bay ? bay.getBoundingClientRect() : { left: -9999, top: 0, width: 0, height: 0 }, rx = e.left - wr.left, ry = e.top - wr.top; x.save(); x.strokeStyle = "#f6bd2b"; x.strokeRect(rx, ry, e.width, e.height); x.beginPath(); x.rect(rx, ry, e.width, e.height); x.clip(); x.beginPath(); for (let k = -e.height; k < e.width; k += 40) { x.moveTo(rx + k, ry + e.height); x.lineTo(rx + k + e.height, ry); } x.globalAlpha = .5; x.lineWidth = 5; x.stroke(); x.restore();
    x.save(); x.beginPath(); x.rect(0, y0, W, y1 - y0); x.clip(); // the street
    x.strokeStyle = "#efb325"; x.lineWidth = 5 * S; x.setLineDash([34 * S, 26 * S]); strokePath(x, road.map((p) => p)); x.save(); if (ring) { x.beginPath(); x.rect(0, 0, W, H); x.moveTo(ring.cx + ring.R + RW * .62, ring.cy); x.arc(ring.cx, ring.cy, ring.R + RW * .62, 0, Math.PI * 2, true); x.clip("evenodd"); strokePath(x, road); } x.translate(-RW * .02, 0); x.stroke(); x.restore(); x.setLineDash([]); x.restore();
    const bar = (yy, zebra) => { const d = way.at[way.points.findIndex((p) => p[1] > yy)], p = way.where(d); x.save(); x.translate(p.x, p.y); x.rotate(p.angle - Math.PI / 2); x.fillStyle = "#f4efe2"; if (zebra) for (let i = -4; i <= 4; i++) x.fillRect(i * RW * .105 - RW * .03, 0, RW * .06, 74 * S); else x.fillRect(-RW * .46, 0, RW * .44, 13 * S); x.restore(); };
    bar(st.y + st.h * .24, false); bar(st.y + st.h * .275, true);
    const sp = way.where(way.at[way.points.findIndex((p) => p[1] > st.y + st.h * .11)]); x.save(); x.translate(sp.x, sp.y); x.rotate(sp.angle - Math.PI / 2 ); x.scale(1, 2.1); x.font = `900 ${29 * S}px Overpass`; x.textAlign = "center"; x.fillText("STOP", -RW * .24, 12 * S); x.restore();
    x.lineWidth = 5 * S; for (const k of [-1, 1]) { x.beginPath(); x.moveTo(slotX - 48 * S, slot.y + k * PARK * S / 2); x.lineTo(slotX + 44 * S, slot.y + k * PARK * S / 2); x.stroke(); }
  };

  const ground = $("#ground"), canopy = $("#canopy"); ground.textContent = canopy.textContent = "";
  const step = 900, dpr = Math.min(devicePixelRatio || 1, phone ? 2 : 1.5), keep = seeded();
  for (let y = 0; y < H; y += step) {
    const h = Math.min(step, H - y), [c, x] = sheet(W, h, dpr), [p, q] = sheet(W, h, dpr); reseed(keep); c.style.cssText = `top:${y}px;width:${W}px;height:${h}px`; x.translate(0, -y); q.translate(0, -y);
    const seen = (yy, r = 300) => yy + r > y && yy - r < y + h;
    for (const s of lot) { x.fillStyle = pat(x, T.asphalt); x.fillRect(0, s.y, W, s.h + 1); }
    x.fillStyle = pat(x, T.stone); x.fillRect(0, st.y, W, st.h + pk.h);
    x.strokeStyle = "rgba(110,92,72,.33)"; x.lineWidth = 2; const g = phone ? 74 : 132; for (let k = st.y + g; k < rd.y; k += g) { x.beginPath(); x.moveTo(0, k); x.lineTo(W, k); x.stroke(); } for (let k = g * .6; k < W; k += g) { x.beginPath(); x.moveTo(k, st.y); x.lineTo(k, rd.y); x.stroke(); } x.strokeStyle = "rgba(255,250,235,.4)"; x.lineWidth = 1; for (let k = st.y + g; k < rd.y; k += g) { x.beginPath(); x.moveTo(0, k + 2); x.lineTo(W, k + 2); x.stroke(); }
    x.fillStyle = pat(x, T.grass); x.fillRect(0, rd.y, W, rd.h + lk.h);
    // seams between grounds: a kerb with its own shadow
    for (const [yy, up] of [[st.y, 1], [rd.y, 1], [pr.y, -1]]) { softShadow(x, 4, (k) => k.fillRect(-9, yy + (up > 0 ? -4 : -2), W + 20, 14), .5); x.fillStyle = "#cfc6b4"; x.fillRect(0, yy - 7, W, 14); x.fillStyle = "#f0e8d6"; x.fillRect(0, yy - 7, W, 3); }
    const last = route.points.at(-1); // marks and dirt on the lot
    if (phone) skids(x, W * .8, c1.y + 500, 70, 0, 5.4, 9); else { skids(x, W * .54, top.y + top.h - 90, 150, .4, 6.2); skids(x, W * .47, c1.y + 880, 120, 2, 7.4); skids(x, W * .52, bk.y + 640, 170, -1, 4.6); skids(x, W * .95, ine.y + 160, 130, 1, 6); }
    // lake
    if (lk.y + lk.h > y && lk.y < y + h) { const edge = (d) => { x.beginPath(); x.moveTo(W + 40, lk.y - 60); for (let k = lk.y; k <= lk.y + lk.h; k += 8) x.lineTo(Math.min(W + 40, shore(k) + d), k); x.lineTo(W + 40, lk.y + lk.h + 60); x.closePath(); };
      x.save(); x.beginPath(); x.rect(0, lk.y, W, lk.h); x.clip(); edge(-34 * S); x.fillStyle = "#cdb58a"; x.fill(); edge(-34 * S); x.save(); x.clip(); for (let i = 0; i < 900; i++) { const yy = lk.y + rnd() * lk.h, xx = shore(yy) - 34 * S + rnd() * 60 * S, r = between(1.5, 6) * S; x.fillStyle = `hsl(${between(18, 40)},${between(8, 22)}%,${between(38, 72)}%)`; x.beginPath(); x.ellipse(xx, yy, r, r * .75, rnd() * 3, 0, 7); x.fill(); } x.restore();
      edge(0); const g2 = x.createLinearGradient(W * .68, 0, W, 0); g2.addColorStop(0, "#5fa8a6"); g2.addColorStop(.3, "#2c7f93"); g2.addColorStop(1, "#14506f"); x.fillStyle = g2; x.fill(); x.clip();
      for (let i = 0; i < 520; i++) { const yy = lk.y + rnd() * lk.h, xx = between(W * .6, W), l = between(10, 46) * S; x.strokeStyle = `rgba(${rnd() < .5 ? "214,240,236" : "8,44,66"},${between(.06, .2)})`; x.lineWidth = between(1, 2.4); x.beginPath(); x.moveTo(xx, yy); x.quadraticCurveTo(xx + l * .3, yy + l * .5, xx - 3, yy + l); x.stroke(); } x.restore(); }
    // road
    const rp = road; x.save(); x.beginPath(); x.rect(0, st.y - 7, W, pr.y - st.y + 14); x.clip(); x.lineJoin = x.lineCap = "round";
    const band = (w, style) => { x.strokeStyle = style; x.lineWidth = w; strokePath(x, rp); x.stroke(); };
    softShadow(x, 5, (k) => { k.translate(5, 6); k.lineWidth = RW + 18 * S; strokePath(k, rp); k.stroke(); }, .35);
    const bayX = slotX, bayH = (PARK + 104) * S, bay = (m, style) => { x.fillStyle = style; x.beginPath(); x.roundRect(bayX - 52 * S - m, slot.y - bayH - m, 104 * S + m * 2, bayH * 2 + m * 2, 26 * S + m); x.fill(); }; // the parking strip
    band(RW + 20 * S, "#cfc6b4"); bay(10 * S, "#cfc6b4"); band(RW + 12 * S, "#efe7d5"); bay(6 * S, "#efe7d5"); band(RW + 3 * S, "#3a3338"); bay(1.5 * S, "#3a3338"); band(RW, pat(x, T.road)); bay(0, pat(x, T.road));
    if (ring) { const inner = ring.R - RW * .5; x.beginPath(); x.arc(ring.cx, ring.cy, inner + 1, 0, 7); x.fillStyle = "#cfc6b4"; x.fill(); x.beginPath(); x.arc(ring.cx, ring.cy, inner - 9 * S, 0, 7); x.fillStyle = pat(x, T.grass); x.fill(); for (let i = 0; i < 420; i++) { const a = rnd() * 6.3, r = between(.62, .9) * inner; x.fillStyle = ["#f3c22f", "#f7f1df", "#e8602c"][rnd() * 3 | 0]; x.beginPath(); x.arc(ring.cx + Math.cos(a) * r, ring.cy + Math.sin(a) * r, between(1.3, 3) * S + .5, 0, 7); x.fill(); } }
    x.restore();
    for (let i = 0; i < 14; i++) { const s = lot[i % lot.length], ox = rnd() * W, oy = s.y + rnd() * s.h, r = between(12, 34) * S; if (!seen(oy)) continue; const gg = x.createRadialGradient(ox, oy, 0, ox, oy, r); gg.addColorStop(0, "rgba(22,18,24,.42)"); gg.addColorStop(1, "rgba(22,18,24,0)"); x.fillStyle = gg; x.fillRect(ox - r, oy - r, r * 2, r * 2); }
    paintLayer(q); q.setTransform(1, 0, 0, 1, 0, 0); q.globalCompositeOperation = "destination-in"; q.fillStyle = pat(q, T.wear); q.fillRect(0, 0, p.width, p.height); x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = .93; x.drawImage(p, 0, 0); x.restore();
    for (const l of lamps) if (seen(l[1], 420)) lamp(x, l[0], l[1]);
    for (const g3 of gulls) if (seen(g3[1])) gull(x, ...g3);
    for (const k of cones) if (seen(k[1])) cone(x, ...k);
    for (const k of cars) if (seen(k[1])) parked(x, k[0], k[1], k[2], k[3], S);
    for (const t of trees) if (seen(t.y, 460)) treeShadow(x, t);
    // morning light
    const L = x.createLinearGradient(0, 0, W, 0); L.addColorStop(0, "rgba(255,205,130,.26)"); L.addColorStop(.5, "rgba(255,190,140,.09)"); L.addColorStop(1, "rgba(40,40,90,.20)"); x.fillStyle = L; x.fillRect(0, y, W, h);
    ground.append(c);
  }
  const holder = new Map(); // leaves are above the car
  for (const t of trees) { const m = t.r * 1.2, [c, x] = sheet(m * 2, m * 2, dpr); x.translate(m - t.x, m - t.y); treeTop(x, t); c.style.cssText = `left:${t.x - m}px;top:${t.y - m}px;width:${m * 2}px;height:${m * 2}px`; canopy.append(c); }

  // the car: shadow, wheels and body are separate so the shadow keeps falling the same way
  const el = $("#car"); el.textContent = ""; const M = 130; for (const n of ["shade", "wheel", "body"]) { const [c] = sheet(M * 2, M * 2, 2); c.className = n; c.style.cssText = `width:${M * 2 * S}px;height:${M * 2 * S}px;left:${-M * S}px;top:${-M * S}px`; el.append(c); }
  const bodyX = $(".body", el).getContext("2d"); bodyX.translate(M, M); carBody(bodyX, [354, 74, 45], { school: true });
  route.M = M; pose.s = -1; move();
}

const target = () => { const world = $("#world"), top = -world.getBoundingClientRect().top, f = Math.min(1, Math.max(0, top / (world.offsetHeight - innerHeight))); // the car sits where you are reading
  const eye = top + innerHeight * (.5 + .12 * f), p = route.points; if (top < 4) return 0; const first = p[0][1], last = p.at(-1)[1]; const lift = Math.min(1, top / 260); let best = 0; // furthest point of the route at the reading line, spread over the roundabout
  const want = first + (Math.max(first, Math.min(last, eye)) - first) * lift, k = route.park; if (want > k.from && want < k.to) { const f = (want - k.from) / (k.to - k.from), i = k.steps.findIndex((q) => q[0] >= f), [a, b] = [k.steps[i - 1], k.steps[i]]; return a[1] + (b[1] - a[1]) * (f - a[0]) / (b[0] - a[0]); } let a = p.findIndex((q) => q[1] >= want); if (a < 0) a = p.length - 1; let b = a; for (let i = p.length - 1; i > a; i--) if (p[i][1] <= want) { b = i; break; } return Math.max(route.at[a], best) + (route.at[b] - route.at[a]) * .5; };
let last = 0;
function draw() { const { S, M } = route, p = route.where(pose.s), angle = p.facing, a = route.where(pose.s - 16 * S), b = route.where(pose.s + 16 * S), el = $("#car"); el.style.transform = `translate3d(${p.x}px,${p.y}px,0)`; const bend = Math.atan2(Math.sin(b.facing - a.facing), Math.cos(b.facing - a.facing)) * p.way, steer = Math.max(-.6, Math.min(.6, bend * 3));
  const sh = $(".shade", el).getContext("2d"); sh.setTransform(2, 0, 0, 2, 0, 0); sh.clearRect(0, 0, 260, 260); sh.translate(M, M); carShadow(sh, angle); const w = $(".wheel", el).getContext("2d"); w.setTransform(2, 0, 0, 2, 0, 0); w.clearRect(0, 0, 260, 260); w.translate(M, M); w.rotate(angle); wheels(w, steer); $(".body", el).style.transform = `rotate(${angle}rad)`; }
let busy = false;
function move() { if (busy) return; busy = true; const go = () => { const t = target(), d = t - pose.s; if (pose.s < 0 || still) pose.s = t; else pose.s += Math.sign(d) * Math.min(Math.abs(d) * .11, 46); draw(); if (Math.abs(t - pose.s) > .4) requestAnimationFrame(go); else busy = false; }; requestAnimationFrame(go); }

document.fonts.load("900 40px Overpass").then(() => { T = makeTextures(); document.documentElement.style.setProperty("--wear", `url(${T.wear.toDataURL()})`); build(); document.documentElement.dataset.ready = 1; });
addEventListener("scroll", () => route && move(), { passive: true });
let w0 = innerWidth, timer; addEventListener("resize", () => { if (innerWidth === w0) return; w0 = innerWidth; clearTimeout(timer); timer = setTimeout(build, 200); });
