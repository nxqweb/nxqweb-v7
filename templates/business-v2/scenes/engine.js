// Moving backgrounds (2026-12-24): a scene drawn live by the visitor's graphics chip, with the client's own logo as part of it. No video, no picture files, nothing loaded from other sites.
// This file runs any scene; the other .js files here are the scenes, ./start.js switches one on for a site. Only the chosen scene is copied to a client's site
// (sceneFilesFor in supabase/functions/_shared/design-mixer.mjs). The setup form's live preview uses the same files.
const HEAD = `#version 300 es
precision highp float; precision highp int;
uniform vec2 uRes; uniform float uT; uniform vec3 uFocus; uniform float uScroll; uniform vec2 uPtr; uniform vec3 uRip[6]; uniform vec4 uTint; uniform float uTones;
uniform sampler2D uLogo; uniform sampler2D uBase; uniform sampler2D uLayA; uniform sampler2D uLayB;
out vec4 O;
const float TAU=6.2831853;
float h1(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
vec2 h2(vec2 p){float n=h1(p);return vec2(n,h1(p+n+17.3));}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y);}
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*vn(p);p=rot(.6)*p*2.03+7.1;a*=.5;}return s/.9375;}
vec3 logo(vec2 p){vec2 u=p*.5+.5;if(u.x<0.||u.y<0.||u.x>1.||u.y>1.)return vec3(0);return textureLod(uLogo,u,0.).rgb;}
vec3 finish(vec3 c){c+=(h1(gl_FragCoord.xy+fract(uT))-.5)/255.;return c;}
`;
const VERTEX = `#version 300 es
in vec2 a;void main(){gl_Position=vec4(a,0,1);}`;
const SIZE = 512; // the logo picture the scenes read

// ---- the logo as a shape -----------------------------------------------------------------------------------------------------------------------------------------
// Works out the shape of any logo from its pixels: red = the shape, blue = where its second color is. Returns null when there is no clear shape in it (a photo, a plain box, an almost empty
// picture) or when it is so wide that it could not be read as tiles, foam or leaves. The page then uses the first letter of the business name.
export function shapeFromPixels(data, width, height) {
  const count = width * height;
  let clear = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 128) clear += 1;
  const cover = new Float32Array(count);
  if (clear > count * 0.03) for (let i = 0; i < count; i += 1) cover[i] = data[i * 4 + 3] / 255;
  else {
    // A picture without see-through parts: whatever differs from the color around its edge, if that edge is one color.
    const edge = [];
    for (let x = 0; x < width; x += 1) edge.push(x, (height - 1) * width + x);
    for (let y = 0; y < height; y += 1) edge.push(y * width, y * width + width - 1);
    const mean = [0, 1, 2].map((c) => edge.reduce((sum, i) => sum + data[i * 4 + c], 0) / edge.length);
    const away = (i) => Math.hypot(data[i * 4] - mean[0], data[i * 4 + 1] - mean[1], data[i * 4 + 2] - mean[2]);
    if (edge.filter((i) => away(i) > 40).length > edge.length * 0.06) return null;
    for (let i = 0; i < count; i += 1) cover[i] = Math.min(1, Math.max(0, (away(i) - 36) / 48));
  }
  let [left, top, right, bottom, area] = [width, height, -1, -1, 0];
  const bins = new Map();
  for (let i = 0; i < count; i += 1) {
    if (cover[i] < 0.5) continue;
    const x = i % width; const y = (i - x) / width;
    left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); area += 1;
    const key = (data[i * 4] >> 5 << 6) | (data[i * 4 + 1] >> 5 << 3) | (data[i * 4 + 2] >> 5);
    const bin = bins.get(key) ?? [0, 0, 0, 0];
    bin[0] += 1; for (let c = 0; c < 3; c += 1) bin[c + 1] += data[i * 4 + c];
    bins.set(key, bin);
  }
  if (right < left) return null;
  const [w, h] = [right - left + 1, bottom - top + 1];
  if (w / h > 2.4 || h / w > 2.4 || area < w * h * 0.06 || Math.max(w, h) < 24) return null;
  const main = [...bins.values()].sort((a, b) => b[0] - a[0])[0];
  const second = new Float32Array(count);
  let tones = 0;
  for (let i = 0; i < count; i += 1) {
    if (cover[i] < 0.5) continue;
    const far = Math.hypot(data[i * 4] - main[1] / main[0], data[i * 4 + 1] - main[2] / main[0], data[i * 4 + 2] - main[3] / main[0]);
    second[i] = Math.min(1, Math.max(0, (far - 70) / 60));
    tones += second[i];
  }
  tones /= area;
  if (area > w * h * 0.94 && tones < 0.03) return null; // a plain filled box says nothing
  return { cover, second, tones, box: { left, top, width: w, height: h } };
}

const sheet = (doc, width, height = width) => Object.assign(doc.createElement("canvas"), { width, height });
// The texture: red sharp shape, green the same shape softened, blue the second color.
function logoTexture(doc, picture) {
  const context = picture.getContext("2d");
  const small = sheet(doc, 40); const soft = sheet(doc, SIZE);
  for (const [from, to] of [[picture, small], [small, soft]]) { const c = to.getContext("2d"); c.imageSmoothingQuality = "high"; c.drawImage(from, 0, 0, to.width, to.height); }
  const out = context.getImageData(0, 0, SIZE, SIZE); const blurred = soft.getContext("2d").getImageData(0, 0, SIZE, SIZE).data;
  for (let i = 0; i < out.data.length; i += 4) { out.data[i + 2] = out.data[i + 2] * out.data[i + 3] / 255; out.data[i] = out.data[i + 3]; out.data[i + 1] = blurred[i + 3]; out.data[i + 3] = 255; }
  return out;
}
export function logoFromImage(doc, image) {
  try {
    const [nw, nh] = [image.naturalWidth, image.naturalHeight];
    if (!nw || !nh) return null;
    const scale = Math.min(1, SIZE / Math.max(nw, nh)); const [w, h] = [Math.max(1, Math.round(nw * scale)), Math.max(1, Math.round(nh * scale))];
    const raw = sheet(doc, w, h); const context = raw.getContext("2d", { willReadFrequently: true });
    context.drawImage(image, 0, 0, w, h);
    const picture = context.getImageData(0, 0, w, h); const shape = shapeFromPixels(picture.data, w, h);
    if (!shape) return null;
    for (let i = 0; i < shape.cover.length; i += 1) { picture.data[i * 4] = 255; picture.data[i * 4 + 1] = 255; picture.data[i * 4 + 2] = shape.second[i] * 255; picture.data[i * 4 + 3] = shape.cover[i] * 255; }
    context.putImageData(picture, 0, 0);
    const { left, top, width, height } = shape.box; const fit = SIZE * 0.88 / Math.max(width, height);
    const out = sheet(doc, SIZE); const c = out.getContext("2d"); c.imageSmoothingQuality = "high";
    c.drawImage(raw, left, top, width, height, (SIZE - width * fit) / 2, (SIZE - height * fit) / 2, width * fit, height * fit);
    return { picture: logoTexture(doc, out), tones: shape.tones };
  } catch { return null; } // a picture the browser will not let us read
}
export function logoFromLetter(doc, name, font = "system-ui, sans-serif") {
  const letter = (String(name ?? "").match(/[\p{L}\p{N}]/u)?.[0] ?? "N").toUpperCase();
  const out = sheet(doc, SIZE); const c = out.getContext("2d");
  c.fillStyle = "#ffff00"; c.textAlign = "center"; c.textBaseline = "alphabetic"; c.font = `800 ${SIZE * 0.8}px ${font}`;
  const m = c.measureText(letter); const tall = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent; const wide = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
  const fit = SIZE * 0.84 / Math.max(tall, wide, 1);
  c.setTransform(fit, 0, 0, fit, SIZE / 2, SIZE / 2); c.fillText(letter, (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2, (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  return { picture: logoTexture(doc, out), tones: 0 };
}

// How far every point of the logo's square is from the edge of its shape, for scenes that draw its outline: 1 = half the square, inside is positive. channel 2 gives the second color's edge instead.
// room: how much of the page around the logo is measured too (1 = only its square). Returns { size, far } for a square of size by size points, enough for lines and quick on old phones.
export function logoDistance(logo, channel = 0, room = 1) {
  const size = SIZE / 2; const { data } = logo.picture; const much = 1e9;
  const line = (f, at, step) => { // distance along one row or column (Felzenszwalb and Huttenlocher)
    const v = new Int32Array(size); const z = new Float64Array(size + 1); const row = new Float64Array(size);
    for (let i = 0; i < size; i += 1) row[i] = f[at + i * step];
    let k = 0; z[0] = -much; z[1] = much;
    for (let q = 1; q < size; q += 1) {
      let s = (row[q] + q * q - row[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]);
      while (s <= z[k]) { k -= 1; s = (row[q] + q * q - row[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]); }
      k += 1; v[k] = q; z[k] = s; z[k + 1] = much;
    }
    for (let q = 0, n = 0; q < size; q += 1) { while (z[n + 1] < q) n += 1; f[at + q * step] = (q - v[n]) ** 2 + row[v[n]]; }
  };
  const [out, inn] = [new Float64Array(size * size), new Float64Array(size * size)];
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
    let c = 0;
    for (let n = 0; n < 9; n += 1) {
      const [X, Y] = [x + (n % 3) / 3, y + Math.floor(n / 3) / 3].map((v) => Math.round(SIZE / 2 + (v + 0.17 - size / 2) * 2 * room));
      if (X >= 0 && Y >= 0 && X < SIZE && Y < SIZE) c += data[(Y * SIZE + X) * 4 + channel] / 2295;
    }
    const i = y * size + x; out[i] = c > 0.995 ? 0 : c <= 0 ? much : Math.max(0, 0.5 - c) ** 2; inn[i] = c <= 0 ? 0 : c > 0.995 ? much : Math.max(0, c - 0.5) ** 2;
  }
  for (const f of [out, inn]) { for (let x = 0; x < size; x += 1) line(f, x, size); for (let y = 0; y < size; y += 1) line(f, y * size, 1); }
  const far = new Float32Array(size * size);
  for (let i = 0; i < far.length; i += 1) far[i] = (Math.sqrt(Math.min(inn[i], much)) - Math.sqrt(Math.min(out[i], much))) / (size / 2) * room;
  return { size, far };
}

// For a second line drawn around the logo at some distance: closed-in places (the holes of a ring, a narrow gap) count as near the shape, so no stray dots appear in them. reach: how far out counts as outside.
export function outsideOnly({ size, far }, reach) {
  const free = new Uint8Array(size * size); const todo = [0]; free[0] = 1;
  while (todo.length) {
    const i = todo.pop(); const x = i % size;
    for (const j of [x > 0 ? i - 1 : -1, x < size - 1 ? i + 1 : -1, i - size, i + size]) if (j >= 0 && j < free.length && !free[j] && far[j] < -reach) { free[j] = 1; todo.push(j); }
  }
  return { size, far: far.map((v, i) => (free[i] ? v : Math.max(v, -reach))) };
}

// The client's own color, darkened until a pale logo stands out on it. "" = the scene keeps its own colors.
export function tintFrom(color) {
  const hex = /^#([0-9a-f]{6})$/i.exec(String(color ?? "").trim())?.[1];
  if (!hex) return [0, 0, 0, 0];
  const rgb = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const light = 0.2126 * rgb[0] ** 2.2 + 0.7152 * rgb[1] ** 2.2 + 0.0722 * rgb[2] ** 2.2;
  const dim = light > 0.16 ? (0.16 / light) ** (1 / 2.2) : 1;
  return [...rgb.map((v) => v * dim), 1];
}

// ---- the scene ---------------------------------------------------------------------------------------------------------------------------------------------------
// scene: one of the scene files here. stage(): the empty box the logo belongs in, or null on pages without one. view: the window the page is in (the setup form's preview draws
// into its own frame). size(): how big the picture is on the page. manual: draws only when asked (tests and pictures). Returns null when the browser cannot do it; the page then keeps its plain colors.
export function startScene(canvas, { scene, logo, stage = () => null, tint = "", view = window, size = () => [canvas.clientWidth, canvas.clientHeight], manual = false, quality: asked = 0, start = 2.5 }) {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: Boolean(scene.leafVertex), powerPreference: "low-power", preserveDrawingBuffer: manual });
  if (!gl) return null;
  const doc = canvas.ownerDocument;
  const shader = (type, source) => { const s = gl.createShader(type); gl.shaderSource(s, source); gl.compileShader(s); return s; };
  const program = (vertex, fragment) => {
    const p = gl.createProgram(); const parts = [shader(gl.VERTEX_SHADER, vertex), shader(gl.FRAGMENT_SHADER, fragment)];
    parts.forEach((s) => gl.attachShader(p, s)); gl.bindAttribLocation(p, 0, "a"); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(parts.map((s) => gl.getShaderInfoLog(s)).join("\n") || "scene did not start");
    const u = {}; const total = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < total; i += 1) { const name = gl.getActiveUniform(p, i).name.replace("[0]", ""); u[name] = gl.getUniformLocation(p, name); }
    return { p, u };
  };
  const texture = (unit, source, wrap = gl.CLAMP_TO_EDGE, mip = false) => {
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    if (source) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (mip) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  };
  const quad = gl.createVertexArray();
  let main; let base; let leaf; let leaves;
  try {
    texture(0, logo.picture); texture(1, null);
    if (scene.layers) scene.layers(doc, logo).forEach((layer, i) => texture(2 + i, layer, gl.MIRRORED_REPEAT, true));
    main = program(VERTEX, HEAD + scene.main);
    base = scene.base ? program(VERTEX, HEAD + scene.base) : null;
    leaf = scene.leafVertex ? program(`#version 300 es\n${scene.leafVertex}`, `#version 300 es\n${scene.leafFragment}`) : null;
  } catch (error) { console.warn("Moving background is off:", error.message); gl.getExtension("WEBGL_lose_context")?.loseContext(); return null; }
  gl.bindVertexArray(quad); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  if (leaf) leaves = leafSpots(gl, leaf, logo);

  const colors = tintFrom(tint);
  const top = manual ? asked || 1 : asked || Math.min(view.devicePixelRatio || 1, 1.5);
  let quality = top; let baseOld = true; let focus = [0, 0, 1]; let scroll = 0; let now = 0; let pointer = [0, 0]; let aim = [0, 0]; let ringAt = 0; let tall = 1;
  const rings = Array.from({ length: 6 }, () => [0, 0, -100]);
  const measure = () => {
    const [w, h] = size(); tall = Math.max(1, h); const [W, H] = [Math.max(2, Math.round(w * quality)), Math.max(2, Math.round(h * quality))];
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    const box = stage()?.getBoundingClientRect();
    focus = (box?.width ? [box.left + box.width / 2, box.top + view.scrollY + box.height / 2, Math.min(box.width, box.height) / 2] : w > 900 ? [w * 0.8, h * 0.44, Math.min(w, h) * 0.2] : [w * 0.5, h * 0.36, Math.min(w, h) * 0.24]).map((v) => v * quality);
    baseOld = true;
  };
  const lift = () => (scene.follow ? scroll * canvas.height * scene.follow : 0);
  const use = ({ p, u }) => {
    gl.useProgram(p);
    const set = (name, how, ...values) => { if (u[name]) gl[how](u[name], ...values); };
    set("uRes", "uniform2f", canvas.width, canvas.height); set("uT", "uniform1f", now); set("uFocus", "uniform3f", focus[0], focus[1] - lift(), focus[2]); set("uScroll", "uniform1f", scroll); set("uPtr", "uniform2f", ...pointer);
    set("uRip", "uniform3fv", new Float32Array(rings.flat())); set("uTint", "uniform4f", ...colors); set("uTones", "uniform1f", logo.tones);
    ["uLogo", "uBase", "uLayA", "uLayB"].forEach((name, unit) => set(name, "uniform1i", unit));
  };
  const draw = (time) => {
    now = time; scroll = view.scrollY / tall; pointer = pointer.map((v, i) => v + (aim[i] - v) * 0.06);
    gl.viewport(0, 0, canvas.width, canvas.height); gl.bindVertexArray(quad); gl.disable(gl.BLEND);
    if (base && baseOld) { use(base); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.activeTexture(gl.TEXTURE1); gl.copyTexImage2D(gl.TEXTURE_2D, 0, gl.RGB, 0, 0, canvas.width, canvas.height, 0); }
    baseOld = false; use(main); gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (leaf && scroll < 1.4) { use(leaf); gl.bindVertexArray(leaves.array); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, leaves.count); }
  };
  const ripple = (x, y) => { const [px, py] = [(x * quality - focus[0]) / focus[2], (y * quality - focus[1] + lift()) / focus[2]]; const lean = Math.max(0.35, 1 + 0.085 * py); rings[ringAt] = [px / lean, py / lean, now]; ringAt = (ringAt + 1) % 6; };
  measure();
  if (manual) return { draw, measure, ripple, stop() {} };

  // Moves only while it can be seen and motion is welcome. A device that cannot keep up gets a smaller picture first, then the still one. Touch screens draw 30 pictures a second to save battery.
  const less = view.matchMedia("(prefers-reduced-motion: reduce)"); const pace = view.matchMedia("(pointer: coarse)").matches ? 31 : 15;
  let request = 0; let last = 0; let clock = start; let slow = 0; let still = false; let ringLast = 0; let gone = false;
  const loop = (time) => {
    request = window.requestAnimationFrame(loop);
    const gap = last ? time - last : 16;
    if (gap < pace) return;
    last = time; clock += Math.min(gap, 100) / 1000; draw(clock);
    slow = gap > pace + 26 && gap < 1000 ? slow + 1 : Math.max(0, slow - 0.3);
    if (slow <= 24) return;
    slow = 0;
    if (quality > 0.55) { quality = Math.max(0.5, quality * 0.7); measure(); } else { still = true; decide(); }
  };
  const decide = () => {
    const run = !document.hidden && !less.matches && !still;
    if (run && !request) { last = 0; request = window.requestAnimationFrame(loop); }
    if (!run && request) { window.cancelAnimationFrame(request); request = 0; }
    if (!run && !document.hidden) draw(clock);
  };
  const refresh = () => { measure(); if (!request) draw(clock); };
  const onScroll = () => { if (!request) draw(clock); };
  const onMove = (event) => {
    aim = [event.clientX / view.innerWidth * 2 - 1, event.clientY / view.innerHeight * 2 - 1];
    if (scene.ripples && request && event.timeStamp - ringLast > 260) { ringLast = event.timeStamp; ripple(event.clientX, event.clientY); }
  };
  const lost = (event) => { event.preventDefault(); still = true; window.cancelAnimationFrame(request); request = 0; };
  const listeners = [[view, "resize", refresh], [view, "scroll", onScroll], [view, "pointermove", onMove], [view, "pointerdown", onMove], [document, "visibilitychange", decide], [less, "change", decide], [canvas, "webglcontextlost", lost]];
  listeners.forEach(([target, name, run]) => target.addEventListener(name, run, { passive: name !== "webglcontextlost" }));
  doc.fonts?.ready.then(refresh);
  // The page around the logo's box can still shift (a late logo, a longer headline): look again when it does.
  const watch = view.ResizeObserver ? new view.ResizeObserver(refresh) : null;
  if (doc.body) watch?.observe(doc.body);
  // The page's own script can still move the logo's box to the other side (a mark on the opening) without changing any size. With less motion asked for, that move
  // itself takes effect a frame late (a11y.css shortens every transition to almost nothing), so look once more after two frames.
  const settle = () => { refresh(); window.requestAnimationFrame(() => window.requestAnimationFrame(() => { if (!gone) refresh(); })); };
  const opening = stage()?.parentElement; const marks = opening && view.MutationObserver ? new view.MutationObserver(settle) : null;
  marks?.observe(opening, { attributes: true });
  decide(); settle();
  return { draw, measure, ripple, refresh, stop() { window.cancelAnimationFrame(request); request = 0; still = true; gone = true; watch?.disconnect(); marks?.disconnect(); listeners.forEach(([target, name, run]) => target.removeEventListener(name, run)); gl.getExtension("WEBGL_lose_context")?.loseContext(); } };
}

// Where each leaf belongs: spread evenly over the logo's shape, always the same way.
function leafSpots(gl, leaf, logo) {
  let seed = 5; const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const spots = []; const step = 9.5; const { data } = logo.picture; const at = (v) => Math.min(SIZE - 1, Math.round(v + random() * step));
  for (let y = 0; y < SIZE; y += step) for (let x = 0; x < SIZE; x += step) { const X = at(x); const Y = at(y); const i = (Y * SIZE + X) * 4; if (data[i] > 128) spots.push([random(), random(), random(), random(), X / SIZE * 2 - 1, Y / SIZE * 2 - 1, data[i + 2] / 255]); }
  spots.sort((a, b) => a[3] - b[3]);
  const array = gl.createVertexArray(); gl.bindVertexArray(array);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(spots.flat()), gl.STATIC_DRAW);
  for (const [name, size, offset] of [["s", 4, 0], ["g", 3, 16]]) { const place = gl.getAttribLocation(leaf.p, name); gl.enableVertexAttribArray(place); gl.vertexAttribPointer(place, size, gl.FLOAT, false, 28, offset); gl.vertexAttribDivisor(place, 1); }
  return { array, count: spots.length };
}
