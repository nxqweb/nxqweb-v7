import { siteConfig } from './site.config.js';

// Privacy, terms, accessibility, "page not found" and the location pages. They read fine without this script; it only adds what is decided in the visitor's browser:
// light or dark when the site offers both, and the client's logo in the header. Same names and rules as app.js.
const { design, brand } = siteConfig ?? {};
const root = document.documentElement;

if (design?.colorMode === 'both') {
  let mode = '';
  try { mode = window.localStorage.getItem('nxq-site-mode') ?? ''; } catch { /* private window */ }
  if (mode !== 'light' && mode !== 'dark') mode = window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  root.dataset.mode = mode;
}
document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(root).getPropertyValue('--bg').trim() || '#070b12');
document.querySelectorAll('footer nav a').forEach((link) => { if (link.pathname === window.location.pathname) link.setAttribute('aria-current', 'page'); });

// Only a logo under ./brand/ with a name WE chose is ever loaded. "Logo in the footer" keeps the letter mark up here, as on the main pages.
const plate = document.getElementById('brand-logo-plate');
const picture = document.getElementById('brand-logo');
const src = brand?.logo?.src;
if (plate && picture && design?.logoSpot !== 'footer' && typeof src === 'string' && /^\.\/brand\/logo\.(?:png|webp|jpe?g)$/i.test(src)) {
  const probe = new Image();
  probe.onload = () => {
    picture.src = probe.src;
    plate.dataset.tone = tone(probe);
    plate.hidden = false;
    document.getElementById('brand-mark').hidden = true;
    if (brand.logo.showName === false) document.getElementById('brand-name').hidden = true;
  };
  probe.src = src.slice(1);
}

// A dark logo gets a light plate, a light logo a dark one, a logo with its own solid background a light one (chooseTone in app.js).
function tone(image) {
  try {
    const size = 24;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(image, 0, 0, size, size);
    const { data } = context.getImageData(0, 0, size, size);
    let solid = 0;
    let light = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      solid += 1;
      light += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    }
    return !solid || solid / (size * size) > 0.95 || light / solid / 255 < 0.5 ? 'light' : 'dark';
  } catch { return 'light'; }
}
