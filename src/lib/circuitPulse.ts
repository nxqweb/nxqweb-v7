// Light that runs along the wires of src/assets/circuit.webp into the logo. The coordinates are the picture's own pixels (1536 x 1024), traced from its left half and top and bottom; the right half is the mirror image.
// Drawn on one small canvas at up to 30 frames a second, and only the wires that are on the screen. The caller stops it when the page has scrolled on, the tab is hidden or the device asks for less motion.
export const circuitSize = { width: 1536, height: 1024 };
type Point = readonly [number, number];
type Wire = { points: Point[]; lengths: number[]; total: number; toFrame: boolean; every: number; offset: number };

const half: { points: Point[]; toFrame: boolean }[] = [
  { toFrame: true, points: [[138, 68], [255, 68], [272, 86], [497, 86], [529, 119], [650, 243]] },
  { toFrame: true, points: [[60, 186], [245, 186], [295, 242], [424, 242], [470, 242], [536, 309], [574, 310]] },
  { toFrame: true, points: [[75, 368], [190, 368], [225, 403], [426, 403], [450, 419], [546, 417]] },
  { toFrame: false, points: [[0, 418], [306, 419]] },
  { toFrame: true, points: [[55, 481], [180, 481], [225, 437], [383, 437], [400, 455], [498, 455], [512, 472], [545, 472]] },
  { toFrame: false, points: [[262, 546], [300, 546], [363, 481], [440, 479]] },
  { toFrame: true, points: [[112, 597], [217, 597], [243, 568], [478, 568], [534, 513], [573, 513]] },
  { toFrame: false, points: [[113, 648], [218, 648], [252, 611], [375, 611], [416, 570]] },
  { toFrame: true, points: [[200, 740], [390, 740], [400, 730], [508, 730], [549, 689], [648, 591]] },
  { toFrame: true, points: [[602, 0], [672, 71], [672, 161], [699, 188], [699, 220]] },
  { toFrame: false, points: [[667, 0], [710, 43], [710, 110], [739, 139], [739, 199]] },
  { toFrame: true, points: [[600, 821], [671, 750], [671, 662], [699, 634], [699, 610]] },
  { toFrame: false, points: [[645, 816], [717, 744], [717, 698], [740, 675], [740, 630]] },
];
const middle: { points: Point[]; toFrame: boolean }[] = [
  { toFrame: true, points: [[767, 0], [767, 222]] },
  { toFrame: true, points: [[767, 815], [767, 608]] },
];
const frame: Point[] = [[546, 417], [652, 237], [884, 237], [989, 417], [884, 596], [652, 596]];
export const pulseSpeed = 230; // picture pixels a second
const tail = 150;

function measure({ points, toFrame }: { points: Point[]; toFrame: boolean }, index: number): Wire {
  const lengths = points.slice(1).map(([x, y], i) => Math.hypot(x - points[i][0], y - points[i][1]));
  // Uneven gaps, so the wires never fire all at once and the pattern does not visibly repeat.
  const every = 3.4 + ((index * 37) % 23) / 10;
  return { points, lengths, total: lengths.reduce((a, b) => a + b, 0), toFrame, every, offset: ((index * 61) % 47) / 47 * every };
}
export const circuitWires: Wire[] = [...half, ...half.map((w) => ({ ...w, points: w.points.map(([x, y]) => [circuitSize.width - 1 - x, y] as const) })), ...middle].map(measure);

function pointAt(wire: Wire, distance: number): Point {
  let left = Math.max(0, Math.min(wire.total, distance));
  for (let i = 0; i < wire.lengths.length; i += 1) {
    if (left <= wire.lengths[i]) { const t = wire.lengths[i] ? left / wire.lengths[i] : 0; const [a, b] = [wire.points[i], wire.points[i + 1]]; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }
    left -= wire.lengths[i];
  }
  return wire.points[wire.points.length - 1];
}

// Starts the light inside `canvas`, which fills the same box as the picture's holder. Returns the stop function.
export function runCircuitPulse(canvas: HTMLCanvasElement, stage: HTMLElement, isLight: () => boolean, onTooSlow: () => void): () => void {
  const context = canvas.getContext("2d");
  if (!context) return () => {};
  let request = 0;
  let last = 0;
  let started = 0;
  let slow = 0;
  let energy = 0;

  const draw = (now: number) => {
    request = window.requestAnimationFrame(draw);
    if (now - last < 31) return;
    const gap = last ? now - last : 33;
    last = now;
    started ||= now;
    // A device that cannot keep up gets the still picture instead of a stutter.
    slow = gap > 70 && gap < 1000 ? slow + 1 : Math.max(0, slow - 0.25);
    if (slow > 25) { stop(); onTooSlow(); return; }

    const box = canvas.getBoundingClientRect();
    const [width, height] = [Math.round(box.width), Math.round(box.height)];
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    const picture = stage.getBoundingClientRect();
    const scale = picture.width / circuitSize.width;
    const [left, top] = [picture.left - box.left, picture.top - box.top];
    const ink = isLight() ? "24, 28, 36" : "255, 255, 255";
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, width, height);
    context.setTransform(scale, 0, 0, scale, left, top);
    context.lineCap = "round";
    context.lineJoin = "round";
    const seconds = (now - started) / 1000;
    const [seenFrom, seenTo] = [-left / scale - 40, (width - left) / scale + 40];

    for (const wire of circuitWires) {
      const travelled = ((seconds + wire.offset) % wire.every) * pulseSpeed;
      if (travelled > wire.total + tail) continue;
      if (wire.toFrame && travelled >= wire.total && travelled < wire.total + pulseSpeed * gap / 1000) energy = Math.min(1, energy + 0.34);
      const head = pointAt(wire, travelled);
      if (head[0] < seenFrom || head[0] > seenTo) continue;
      const fadeIn = Math.min(1, travelled / 90);
      let from = pointAt(wire, travelled - tail);
      for (let step = 1; step <= 10; step += 1) {
        const to = pointAt(wire, travelled - tail + (tail * step) / 10);
        context.strokeStyle = `rgba(${ink}, ${(0.9 * fadeIn * (step / 10) ** 2).toFixed(3)})`;
        context.lineWidth = 1.4 + step * 0.16;
        context.beginPath(); context.moveTo(from[0], from[1]); context.lineTo(to[0], to[1]); context.stroke();
        from = to;
      }
      if (travelled < wire.total + 20) {
        const glow = context.createRadialGradient(head[0], head[1], 0, head[0], head[1], 17);
        glow.addColorStop(0, `rgba(${ink}, ${0.95 * fadeIn})`); glow.addColorStop(0.2, `rgba(${ink}, ${0.5 * fadeIn})`); glow.addColorStop(1, `rgba(${ink}, 0)`);
        context.fillStyle = glow; context.fillRect(head[0] - 17, head[1] - 17, 34, 34);
      }
    }

    // What arrives lights up the frame around the logo, then the logo itself, and fades again.
    energy *= 0.945 ** (gap / 33);
    if (energy > 0.01) {
      context.beginPath(); frame.forEach(([x, y], i) => (i ? context.lineTo(x, y) : context.moveTo(x, y))); context.closePath();
      context.strokeStyle = `rgba(${ink}, ${(energy * 0.3).toFixed(3)})`; context.lineWidth = 13; context.stroke();
      context.strokeStyle = `rgba(${ink}, ${(energy * 0.9).toFixed(3)})`; context.lineWidth = 3; context.stroke();
      const core = context.createRadialGradient(767, 417, 20, 767, 417, 190);
      core.addColorStop(0, `rgba(${ink}, ${(energy * 0.42).toFixed(3)})`); core.addColorStop(1, `rgba(${ink}, 0)`);
      context.fillStyle = core; context.fillRect(577, 227, 380, 380);
    }
  };
  const stop = () => { window.cancelAnimationFrame(request); request = 0; context.setTransform(1, 0, 0, 1, 0, 0); context.clearRect(0, 0, canvas.width, canvas.height); };
  request = window.requestAnimationFrame(draw);
  return stop;
}
