import { siteConfig } from '../site.config.js';
import { logoFromImage, logoFromLetter, startScene } from './engine.js';

// Switches the moving background on. The builder adds this script (and data-scene on <html>) only when the client picked one. If anything is missing the page keeps the scene's plain colors.
const SCENES = ['pool', 'coffee', 'trees', 'bubbles', 'silk', 'blueprint', 'carpaint', 'neon', 'coals', 'custom'];
const root = document.documentElement;
const name = root.dataset.scene;

function loadLogo() {
  // Only a logo under ./brand/ with a name WE chose is ever loaded, as in app.js.
  const src = siteConfig?.brand?.logo?.src;
  if (typeof src !== 'string' || !/^\.\/brand\/logo\.(?:png|webp|jpe?g)$/i.test(src)) return Promise.resolve(null);
  return new Promise((resolve) => { const image = new Image(); image.onload = () => resolve(image); image.onerror = () => resolve(null); image.src = src; });
}

async function begin() {
  const stage = document.getElementById('scene-stage');
  const image = await loadLogo();
  const canvas = document.createElement('canvas');
  canvas.className = 'scene-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.prepend(canvas);
  const style = getComputedStyle(root);
  const font = style.getPropertyValue('--display').trim() || style.fontFamily;
  try { await document.fonts?.load(`800 100px ${font}`); } catch { /* the letter is drawn in a system font */ }
  let live = null;
  try {
    const made = await import(`./${name}.js`);
    live = startScene(canvas, { scene: made.scene ?? made.sceneFrom(siteConfig?.design?.recipe), stage: () => stage, logo: (image && logoFromImage(document, image)) || logoFromLetter(document, siteConfig?.business?.name, font), tint: style.getPropertyValue('--scene-tint') });
  } catch { /* handled below */ }
  if (live) { root.dataset.sceneOn = 'yes'; return; }
  // No moving picture on this device: the logo itself stands in its place.
  canvas.remove();
  if (stage && image) { image.alt = ''; stage.dataset.tone = document.getElementById('brand-logo-plate')?.dataset.tone ?? 'light'; stage.append(image); }
  root.dataset.sceneOn = 'no';
}
if (SCENES.includes(name)) begin();
