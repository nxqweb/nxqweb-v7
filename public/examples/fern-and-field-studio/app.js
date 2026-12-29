import { siteConfig } from './site.config.js';

const $ = (id) => document.getElementById(id);
const text = (id, value) => { const node = $(id); if (node) node.textContent = value || ''; };

// ---- Pages (multi-page template, v2) ----
// The file name of every page is fixed HERE, never read from the config, so a config can only switch a page on or off and can never point a link somewhere else.
const PAGE_FILES = Object.freeze({ home: './index.html', services: './services.html', about: './about.html', contact: './contact.html' });
const PAGE_LABELS = Object.freeze({ home: 'Home', services: 'Services', about: 'About', contact: 'Contact' });
// Used when a config has no page list: the three Starter pages. Home and Contact can never be switched off.
const DEFAULT_ENABLED = Object.freeze(['home', 'services', 'contact']);

// ---- Languages (owner plan W1, docs/W1_LANGUAGES_DESIGN.md) ----
// A site can be in up to three languages. Each language is a full copy of the site in its own folder (the default at the root, the others at /es/ and so on), so search engines can index each.
// The list below must match supabase/functions/_shared/site-languages.mjs (a test fails on drift). The config can only name languages from this fixed list; nothing from it reaches the page except these fixed names and fixed paths.
const LANG_META = Object.freeze({
  en: ['English', 'ltr'], es: ['Español', 'ltr'], pt: ['Português', 'ltr'], fr: ['Français', 'ltr'], de: ['Deutsch', 'ltr'], ja: ['日本語', 'ltr'],
  zh: ['中文', 'ltr'], ko: ['한국어', 'ltr'], ar: ['العربية', 'rtl'], ru: ['Русский', 'ltr'], hi: ['हिन्दी', 'ltr'],
});

// What the page needs to show: its own language and direction, a link to every language, and (only when the visitor's browser prefers another language the site has) which one to point out.
// Pure: no page access. Returns null for a one-language site, a bad config or an unknown current language, and then the page stays exactly as before. The suggestion is a hint, never a redirect.
function languageModel(languages, pageId, preferred, alreadyChose) {
  if (!languages || typeof languages !== 'object' || !Object.hasOwn(PAGE_FILES, pageId)) return null;
  const base = (value) => { const code = String(value ?? '').trim().toLowerCase().split(/[-_]/)[0]; return Object.hasOwn(LANG_META, code) ? code : ''; };
  const list = [];
  for (const item of Array.isArray(languages.available) ? languages.available : []) {
    const code = base(item);
    if (code && !list.includes(code)) list.push(code);
    if (list.length === 3) break;
  }
  const fallback = base(languages.default) || list[0];
  const current = base(languages.current) || fallback;
  if (list.length < 2 || !list.includes(fallback) || !list.includes(current)) return null;
  const file = PAGE_FILES[pageId].replace(/^\.\//, '');
  const links = list.map((code) => ({ code, label: LANG_META[code][0], href: `${code === fallback ? '/' : `/${code}/`}${file}`, current: code === current }));
  let suggest = '';
  if (!alreadyChose) {
    for (const item of Array.isArray(preferred) ? preferred.slice(0, 10) : []) { const code = base(item); if (code && list.includes(code)) { suggest = code === current ? '' : code; break; } }
  }
  return { lang: current, dir: LANG_META[current][1], links, suggest };
}

function applyLanguages(languages, pageId) {
  let chose = false;
  try { chose = Boolean(localStorage.getItem('nxq-language')); } catch { /* storage can be blocked: then the hint is simply shown */ }
  const model = languageModel(languages, pageId, navigator.languages ? [...navigator.languages] : [navigator.language], chose);
  if (!model) return;
  document.documentElement.lang = model.lang;
  document.documentElement.dir = model.dir;
  const nav = $('language-switcher');
  if (!nav) return;
  nav.textContent = '';
  model.links.forEach((link) => {
    const a = document.createElement('a');
    a.href = link.href;
    a.textContent = link.label;
    a.lang = link.code;
    a.hreflang = link.code;
    if (link.current) a.setAttribute('aria-current', 'true');
    if (link.code === model.suggest) a.className = 'is-suggested';
    a.addEventListener('click', () => { try { localStorage.setItem('nxq-language', link.code); } catch { /* ignore */ } });
    nav.appendChild(a);
  });
  nav.hidden = false;
}

function pageEntries(config) {
  const list = Array.isArray(config.pages) ? config.pages : [];
  const entries = {};
  list.forEach((entry) => { if (entry && typeof entry.id === 'string' && Object.hasOwn(PAGE_FILES, entry.id)) entries[entry.id] = entry; });
  return entries;
}

function enabledPageIds(config) {
  const entries = pageEntries(config);
  const listed = Object.keys(entries).length > 0;
  return new Set(Object.keys(PAGE_FILES).filter((id) => id === 'home' || id === 'contact' || (listed ? entries[id]?.enabled === true : DEFAULT_ENABLED.includes(id))));
}

function currentPageId() {
  const id = document.body?.dataset?.page || 'home';
  return Object.hasOwn(PAGE_FILES, id) ? id : 'home';
}

// Shows only the links to pages that exist, marks the page the visitor is on, and hides every other link that points at a page that is switched off.
function applyPages(config) {
  const enabled = enabledPageIds(config);
  const current = currentPageId();
  document.querySelectorAll('[data-page]').forEach((link) => {
    if (link.tagName !== 'A') return;
    const id = link.dataset.page;
    if (!Object.hasOwn(PAGE_FILES, id)) { link.hidden = true; return; }
    link.setAttribute('href', PAGE_FILES[id]);
    link.hidden = !enabled.has(id);
    if (id === current) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
  });
  // The section links on the home page that lead to a page: hidden when that page is not part of the plan.
  if (!enabled.has('services')) { $('secondary-cta')?.setAttribute('hidden', ''); document.querySelectorAll('.section-more a[href="./services.html"]').forEach((a) => a.parentElement.setAttribute('hidden', '')); }
  const aboutMore = $('about-more');
  if (aboutMore) aboutMore.hidden = !enabled.has('about');
  return enabled;
}

// Each page gets its own title and description (a page entry in the config may set them; otherwise they are made from the page name and the business name).
function pageSeo(config, id) {
  const { business, seo, brand } = config;
  const entry = pageEntries(config)[id] || {};
  const label = PAGE_LABELS[id];
  const title = id === 'home' ? (seo?.title || `${business.name} | Local Services`) : (typeof entry.title === 'string' && entry.title.trim() ? entry.title.trim().slice(0, 70) : `${label} | ${business.name}`);
  const description = typeof entry.description === 'string' && entry.description.trim() ? entry.description.trim().slice(0, 200) : (seo?.description || brand?.subheadline || '');
  return { title, description };
}

function safeTel(value = '') {
  return value.replace(/[^0-9+]/g, '');
}

// ---- Options the client chose in their website brief (see docs/CLIENT_FLOW_V2_PLAN.md) ----
const MODE_KEY = 'nxq-site-mode';
const GALLERY_SRC = /^\.\/gallery\/[a-z0-9][a-z0-9._-]{0,80}\.(?:jpe?g|png|webp)$/i;
// Brand pictures live under ./brand/ with names WE choose (logo.png, background.webp ...). Nothing else is ever loaded as a logo or background.
const LOGO_SRC = /^\.\/brand\/logo\.(?:png|webp|jpe?g)$/i;
const BACKGROUND_SRC = /^\.\/brand\/background\.(?:png|webp|jpe?g)$/i;
const BACKGROUND_STYLES = new Set(['ambient', 'aurora', 'grid', 'spotlight']);
const DEFAULT_BACKGROUND_DIM = 0.6;

function readStoredMode() {
  try { const value = window.localStorage.getItem(MODE_KEY); return value === 'light' || value === 'dark' ? value : ''; } catch { return ''; }
}
function storeMode(value) {
  try { window.localStorage.setItem(MODE_KEY, value); } catch { /* private window: the choice just is not remembered */ }
}
function prefersLight() {
  try { return window.matchMedia('(prefers-color-scheme: light)').matches; } catch { return false; }
}

// Dark (default), Light, or Both: with Both a button lets the visitor switch, and the choice is remembered on their device.
function applyColorMode(design) {
  const configured = ['dark', 'light', 'both'].includes(design?.colorMode) ? design.colorMode : 'dark';
  const toggle = $('mode-toggle');
  const themeColor = document.querySelector('meta[name="theme-color"]');
  const set = (mode) => {
    document.documentElement.dataset.mode = mode;
    document.dispatchEvent(new Event('nxq-mode-change'));
    if (themeColor) themeColor.setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || (mode === 'light' ? '#f5f6fa' : '#070b12'));
    if (toggle) {
      toggle.textContent = mode === 'light' ? 'Dark mode' : 'Light mode';
      toggle.setAttribute('aria-label', mode === 'light' ? 'Switch to dark mode' : 'Switch to light mode');
    }
  };
  if (configured !== 'both') {
    set(configured);
    if (toggle) toggle.hidden = true;
    return;
  }
  set(readStoredMode() || (prefersLight() ? 'light' : 'dark'));
  if (toggle) {
    toggle.hidden = false;
    toggle.addEventListener('click', () => {
      const next = document.documentElement.dataset.mode === 'light' ? 'dark' : 'light';
      set(next);
      storeMode(next);
    });
  }
}

function addMeta(attribute, name, content) {
  const node = document.createElement('meta');
  node.setAttribute(attribute, name);
  node.setAttribute('content', content);
  document.head.append(node);
}

// SEO on (default): Open Graph tags and LocalBusiness structured data built only from facts the client gave us.
// SEO off: the page asks search engines not to list it, and adds nothing extra.
function applySeo(business, seo) {
  if (seo?.enabled === false) {
    addMeta('name', 'robots', 'noindex, nofollow');
    return;
  }
  const page = pageSeo(siteConfig, currentPageId());
  const title = page.title || business.name;
  const description = page.description || '';
  // A build can write these tags (and the structured data) into the saved page itself, so share cards and crawlers that do not run scripts see them; never add a second copy.
  const present = (selector) => Boolean(document.head.querySelector(selector));
  if (!present('meta[property="og:type"]')) addMeta('property', 'og:type', 'website');
  if (!present('meta[property="og:title"]')) addMeta('property', 'og:title', title);
  if (description && !present('meta[property="og:description"]')) addMeta('property', 'og:description', description);
  if (present('script#nxq-ld')) return;
  const data = { '@context': 'https://schema.org', '@type': 'LocalBusiness', name: business.name };
  if (description) data.description = description;
  if (business.phone) data.telephone = business.phone;
  if (business.email) data.email = business.email;
  if (business.serviceArea) data.areaServed = business.serviceArea;
  const script = document.createElement('script');
  script.type = 'application/ld+json';
  script.id = 'nxq-ld';
  script.textContent = JSON.stringify(data);
  document.head.append(script);
}

// "Our work" photos: only files under ./gallery/ with an image extension are shown, and every caption is set as plain text.
function renderGallery(gallery) {
  const section = $('work');
  const grid = $('work-grid');
  const items = (Array.isArray(gallery?.items) ? gallery.items : [])
    .filter((item) => item && typeof item.src === 'string' && GALLERY_SRC.test(item.src))
    .slice(0, 12);
  if (!section || !grid || items.length === 0) return;
  const label = String(gallery?.label || 'Our work').slice(0, 40);
  const eyebrow = section.querySelector('.eyebrow');
  if (eyebrow) eyebrow.textContent = label;
  const navLink = $('nav-work');
  if (navLink) { navLink.textContent = label; navLink.hidden = false; }
  text('work-heading', String(gallery?.title || 'Recent work').slice(0, 80));
  text('work-intro', String(gallery?.intro || '').slice(0, 240));
  const dialog = $('work-dialog');
  grid.innerHTML = '';
  items.forEach((item) => {
    const alt = String(item.alt || '').slice(0, 160);
    const caption = String(item.caption || '').slice(0, 160);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'work-item';
    const image = document.createElement('img');
    image.src = item.src;
    image.alt = alt;
    image.loading = 'lazy';
    image.decoding = 'async';
    button.append(image);
    if (caption) {
      const note = document.createElement('span');
      note.textContent = caption;
      button.append(note);
    }
    button.addEventListener('click', () => {
      const large = $('work-dialog-img');
      if (!dialog || !large || typeof dialog.showModal !== 'function') return;
      large.src = item.src;
      large.alt = alt;
      text('work-dialog-caption', caption);
      dialog.showModal();
    });
    grid.append(button);
  });
  section.hidden = false;
}

// ---- Brand: the client's logo, background and a hero that uses their real services (2026-12-02) ----
function firstLetter(name) {
  const match = String(name || '').match(/[\p{L}\p{N}]/u);
  return match ? match[0].toUpperCase() : 'N';
}

function shorten(value, max) {
  const flat = String(value || '').replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${(space > 40 ? cut.slice(0, space) : cut).replace(/[,.;:\s]+$/, '')}\u2026`;
}

// A logo sits on a small plate whose colour is chosen so the logo stays readable: a dark logo gets a light plate, a light logo a dark one,
// and a logo that comes with its own solid background (a JPG, a PNG with no see-through area) gets a light plate. If anything goes wrong the neutral plate stays.
function chooseTone(image, plates) {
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
    if (solid === 0) return;
    const opaque = solid / (size * size) > 0.95;
    const tone = opaque || light / solid / 255 < 0.5 ? 'light' : 'dark';
    plates.forEach((plate) => { if (plate) plate.dataset.tone = tone; });
  } catch { /* leave the neutral plate */ }
}

// Where the client chose to have their logo (design.logoSpot). Anything unknown is the original look, so an old site config never changes.
const LOGO_SPOTS = ['header_panel', 'header', 'behind', 'centered', 'bar_center', 'bar_right', 'opening_left', 'footer', 'badge'];

function renderLogo(business, brand, spotValue) {
  let spot = LOGO_SPOTS.includes(spotValue) ? spotValue : 'header_panel';
  // Only a side-by-side or color-block opening has a side panel; everywhere else (the signature style too) a panel choice shows the big logo centred above the headline.
  // A faded logo cannot sit behind a solid color block, so there it goes on the panel.
  const { style, opening } = document.documentElement.dataset;
  const hasPanel = opening ? opening === 'split' || opening === 'block' : style !== 'signature';
  if ((spot === 'header_panel' || spot === 'opening_left') && !hasPanel) spot = 'centered';
  if (spot === 'behind' && opening === 'block') spot = 'header_panel';
  const mark = firstLetter(business.name);
  text('brand-mark', mark);
  text('about-mark', mark);
  const logo = brand?.logo;
  if (!logo || typeof logo.src !== 'string' || !LOGO_SRC.test(logo.src)) return;
  const headerPlate = $('brand-logo-plate');
  const heroPlate = $('hero-logo-plate'); // only the home page has a hero
  const headerImage = $('brand-logo');
  const heroImage = $('hero-logo');
  const extraPlate = $('hero-logo-extra'); // the big logo for "behind the headline" and "centered above it"
  const extraImage = $('hero-logo-extra-img');
  if (!headerPlate || !headerImage) return;
  // The logo is only shown once the picture has really loaded; a missing or broken file leaves the letter mark and the normal hero as they were.
  const probe = new Image();
  probe.onload = () => {
    // "Footer" and "badge" show the logo in their own place; with "footer" the top bar keeps the name and letter mark.
    const small = { footer: ['footer-logo-plate', 'footer-logo'], badge: ['logo-badge', 'logo-badge-img'] }[spot];
    const smallPlate = small && $(small[0]);
    if (smallPlate) { $(small[1]).src = logo.src; chooseTone(probe, [smallPlate]); smallPlate.hidden = false; }
    if (spot === 'footer') return;
    headerImage.src = logo.src;
    const bigPanel = spot === 'header_panel' || spot === 'opening_left';
    const bigExtra = (spot === 'behind' || spot === 'centered') && extraPlate && extraImage;
    if (heroImage && bigPanel) heroImage.src = logo.src;
    chooseTone(probe, [headerPlate, bigPanel ? heroPlate : null, bigExtra ? extraPlate : null]);
    headerPlate.hidden = false;
    if (heroPlate && bigPanel) heroPlate.hidden = false;
    if (bigExtra) {
      extraImage.src = logo.src;
      extraPlate.hidden = false;
      document.querySelector('.hero')?.setAttribute('data-logo-spot', spot);
    }
    const mark = $('brand-mark');
    if (mark) mark.hidden = true;
    if (bigPanel) document.querySelector('.hero-visual')?.classList.add('has-logo');
    if (spot === 'opening_left') document.querySelector('.hero')?.setAttribute('data-logo-side', 'left');
    // With showName off the name stays in the page for screen readers and search engines, but is not drawn next to a logo that already spells it.
    if (logo.showName === false) $('brand-name')?.classList.add('sr-only');
  };
  probe.src = logo.src;
}

function parseHex(value) {
  const match = String(value || '').trim().match(/^#([0-9a-f]{6})$/i);
  return match ? [0, 2, 4].map((i) => parseInt(match[1].slice(i, i + 2), 16)) : null;
}
function luminance([r, g, b]) {
  const channel = (v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}
function contrastRatio(a, b) {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

// The least dimming that keeps the page's SOFTEST text comfortably readable (contrast 5 or more, the minimum being 4.5) on THIS picture and THIS colour mode, never less than the dimming asked for.
// It looks at the picture's brightest areas on a dark page and its darkest areas on a light page, because that is where text is hardest to read.
function readableDim(image, asked) {
  try {
    const styles = getComputedStyle(document.documentElement);
    const page = parseHex(styles.getPropertyValue('--bg'));
    // The two softest text colors: small gray text and the small headings in the accent color.
    const softest = ['--muted', '--accent'].map((name) => parseHex(styles.getPropertyValue(name)));
    if (!page || softest.includes(null)) return asked;
    const size = 24;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(image, 0, 0, size, size);
    const { data } = context.getImageData(0, 0, size, size);
    const grays = [];
    for (let i = 0; i < data.length; i += 4) grays.push(0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]);
    grays.sort((a, b) => a - b);
    const darkPage = luminance(page) < 0.5;
    const gray = Math.round(grays[Math.min(grays.length - 1, Math.max(0, Math.floor(grays.length * (darkPage ? 0.9 : 0.1))))]);
    for (let step = 0; step <= 90; step += 1) {
      const dim = Math.round((asked + step * 0.01) * 100) / 100;
      if (dim > 0.92) break;
      const mixed = page.map((channel) => Math.round(gray * (1 - dim) + channel * dim));
      // Aim a little above the 4.5 minimum: real pictures are uneven, so a flat estimate needs some margin.
      if (softest.every((soft) => contrastRatio(mixed, soft) >= 5)) return dim;
    }
    return 0.92;
  } catch { return asked; }
}

function renderBackground(background) {
  const layer = $('site-bg');
  if (!layer || !background || typeof background !== 'object') return;
  const root = document.documentElement;
  if (background.type === 'image' && typeof background.src === 'string' && BACKGROUND_SRC.test(background.src)) {
    const asked = Number(background.dim);
    const dim = Math.min(0.85, Math.max(0, Number.isFinite(asked) && background.dim !== null && background.dim !== '' ? asked : DEFAULT_BACKGROUND_DIM));
    const probe = new Image();
    // Only a picture that really loads is used; the path was checked above, so it can only be a file under ./brand/.
    probe.onload = () => {
      const fit = () => root.style.setProperty('--site-bg-dim', String(readableDim(probe, dim)));
      root.style.setProperty('--site-bg-image', `url("${background.src}")`);
      fit();
      // A visitor who switches between light and dark gets the dimming worked out again for the other palette.
      document.addEventListener('nxq-mode-change', fit);
      root.dataset.bg = 'image';
      layer.hidden = false;
    };
    probe.src = background.src;
    return;
  }
  if (background.type === 'style' && BACKGROUND_STYLES.has(background.style) && background.style !== 'ambient') {
    root.dataset.bg = background.style;
    layer.hidden = false;
  }
}

// The two hero cards show the business's own first two services (instead of the same words on every site); with one service the second card is hidden.
function renderHeroCards(services) {
  const list = (Array.isArray(services) ? services : []).filter((service) => service && service.title);
  [['hero-card-main', list[0], '01'], ['hero-card-alt', list[1], '02']].forEach(([id, service, number]) => {
    const card = $(id);
    if (!card) return;
    if (!service) { if (list.length > 0) card.hidden = true; return; }
    const parts = card.querySelectorAll('span, strong, small');
    if (parts.length < 3) return;
    parts[0].textContent = number;
    parts[1].textContent = shorten(service.title, 40);
    parts[2].textContent = shorten(service.description, 90);
  });
}

// Optional per-site wording for the headings that otherwise use the template's plain default words. Only these named fields are read, each as plain text, trimmed and
// length-capped; anything missing, empty or not a string leaves the default wording exactly as it is.
function applyPageCopy(copy, pageId) {
  const clean = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const put = (id, value, max) => { const t = clean(value, max); if (t) text(id, t); };
  if (!copy || typeof copy !== 'object') return;
  if (pageId === 'home') { put('services-teaser-heading', copy.homeServicesHeading, 80); put('services-teaser-intro', copy.homeServicesIntro, 200); }
  if (pageId === 'services') { put('page-heading', copy.servicesHeading, 80); put('page-intro', copy.servicesIntro, 200); }
  if (pageId === 'about') put('page-heading', copy.aboutHeading, 80);
  if (pageId === 'contact') { put('page-heading', copy.contactHeading, 80); put('page-intro', copy.contactIntro, 200); }
}

// Links the business typed in itself (videos, shop, booking, social). Checked again here even though the builder already checked them: https only, a real host, no passwords.
// Everything is set as plain text; the address only ever goes into href. With none, the whole section stays hidden.
function safeLink(item) {
  if (!item || typeof item.url !== 'string' || typeof item.label !== 'string' || !item.label.trim()) return null;
  let url;
  try { url = new URL(item.url); } catch { return null; }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !host.includes('.') || host === 'localhost' || /\.(localhost|local|internal|lan|home\.arpa)$/.test(host) || /^[\d.]+$/.test(host)) return null;
  const kinds = ['Watch', 'Shop', 'Support', 'Book', 'Follow', 'Link'];
  return { href: url.toString(), label: item.label.trim().slice(0, 60), kind: kinds.includes(item.kind) ? item.kind : 'Link' };
}

function renderCreatorLinks(creatorLinks) {
  const section = $('creator-links');
  const grid = $('creator-links-grid');
  const items = (Array.isArray(creatorLinks?.items) ? creatorLinks.items : []).map(safeLink).filter(Boolean).slice(0, 8);
  if (!section || !grid || items.length === 0) return;
  text('creator-links-heading', String(creatorLinks?.title || 'Find us online').slice(0, 80));
  grid.innerHTML = '';
  items.forEach((item) => {
    const a = document.createElement('a');
    a.className = 'link-card';
    a.href = item.href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer nofollow';
    const tag = document.createElement('span');
    tag.textContent = item.kind;
    const name = document.createElement('strong');
    name.textContent = item.label;
    a.append(tag, name);
    grid.append(a);
  });
  section.hidden = false;
}

// Reviews: only reviews the business supplied itself are shown (a quote and who said it). With none, the whole section stays hidden. Everything is set as plain text.
function renderReviews(reviews) {
  const section = $('reviews');
  const grid = $('reviews-grid');
  const items = (Array.isArray(reviews?.items) ? reviews.items : [])
    .filter((item) => item && typeof item.quote === 'string' && item.quote.trim() && typeof item.name === 'string' && item.name.trim())
    .slice(0, 6);
  if (!section || !grid || items.length === 0) return;
  text('reviews-heading', String(reviews?.title || 'What customers say').slice(0, 80));
  grid.innerHTML = '';
  items.forEach((item) => {
    const card = document.createElement('figure');
    card.className = 'review-card';
    const quote = document.createElement('blockquote');
    quote.textContent = item.quote.trim().slice(0, 400);
    const who = document.createElement('figcaption');
    const detail = typeof item.detail === 'string' ? item.detail.trim().slice(0, 80) : '';
    who.textContent = detail ? `${item.name.trim().slice(0, 60)}, ${detail}` : item.name.trim().slice(0, 60);
    card.append(quote, who);
    grid.append(card);
  });
  section.hidden = false;
}

// Signature style: the last sentence of the headline (or, for a single sentence of six or more words, roughly its last half, at most five words) is set in the accent colour and italic.
// Built from text nodes only (no HTML from the config is ever parsed). The modern style keeps the headline as plain text, exactly as before.
function accentSplit(headline) {
  const t = String(headline || '').trim().replace(/\s+/g, ' ');
  const sentences = /^(.*[.!?])\s+(\S.*)$/.exec(t);
  if (sentences && sentences[2].split(' ').length >= 2) return { lead: sentences[1], tail: sentences[2] };
  const words = t.split(' ');
  if (words.length < 6) return null;
  const n = Math.min(5, Math.max(2, Math.round(words.length * 0.5)));
  return { lead: words.slice(0, -n).join(' '), tail: words.slice(-n).join(' ') };
}

function renderHeadline(headline) {
  const el = $('hero-headline');
  if (!el) return;
  el.textContent = headline;
  if (document.documentElement.dataset.style !== 'signature') return;
  const parts = accentSplit(headline);
  if (!parts) return;
  const em = document.createElement('em');
  em.textContent = parts.tail;
  el.textContent = '';
  el.append(parts.lead, ' ', em);
}

// Marks the big blocks and reveals each one once, the first time it is on screen. Content is hidden ONLY after this has set up (data-reveal), so a page with no
// script support, no IntersectionObserver or "reduce motion" on is always fully visible.
function startScrollReveal() {
  const calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (calm || typeof IntersectionObserver !== 'function') return;
  const targets = document.querySelectorAll('.section-heading, .service-card, .about-copy, .cta-band, .trust-strip, .reviews-grid > *, .links-grid > *');
  if (!targets.length) return;
  const seen = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('is-visible');
      seen.unobserve(entry.target);
    }
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
  for (const el of targets) { el.classList.add('reveal'); seen.observe(el); }
  document.documentElement.dataset.reveal = 'on';
}

// The design mixer: opening, service layout, lettering, corners and logo size are names on <html> that design.css draws. A name that is not on its list is ignored. The builder also writes them
// (and the section order and an own brand color) into the saved page, so the first paint is already right; see supabase/functions/_shared/design-mixer.mjs.
const DESIGN_NAMES = {
  opening: ['split', 'centered', 'photo', 'block', 'type'],
  services: ['cards', 'list', 'tiles'],
  fonts: ['crisp', 'classic', 'friendly', 'strong', 'crafted', 'sharp'],
  corners: ['sharp', 'soft', 'round'],
  logoSize: ['small', 'medium', 'large'],
};
function applyDesignNames(design) {
  const root = document.documentElement;
  for (const [name, allowed] of Object.entries(DESIGN_NAMES)) if (allowed.includes(design?.[name])) root.dataset[name] = design[name];
  const bar = { bar_center: 'center', bar_right: 'right' }[design?.logoSpot];
  if (bar) root.dataset.bar = bar;
}

// "Photo tiles": a service gets one of the business's own photos only when that photo's caption names the service. Otherwise the tile keeps its color.
function tilePhoto(title) {
  const items = Array.isArray(siteConfig.gallery?.items) ? siteConfig.gallery.items : [];
  const name = String(title || '').toLowerCase();
  return name.length < 3 ? '' : items.find((item) => item && typeof item.src === 'string' && GALLERY_SRC.test(item.src) && `${item.caption || ''} ${item.alt || ''}`.toLowerCase().includes(name))?.src ?? '';
}

function render() {
  const { business, brand, services = [], trust, about, seo, design, site, gallery, creatorLinks, reviews } = siteConfig;
  const allowedThemes = new Set(['midnight_blue', 'charcoal_gold', 'forest_emerald', 'royal_violet', 'navy_gold', 'warm_earth', 'fresh_green', 'bold_red', 'soft_pastel', 'ocean_blue']);
  const themeKey = allowedThemes.has(design?.themeKey) ? design.themeKey : 'midnight_blue';
  document.documentElement.dataset.theme = themeKey;
  applyColorMode(design);
  if (site?.smoothScroll === false) document.documentElement.dataset.smooth = 'off';
  // Layout and type style: "modern" is the original two-column look; "signature" is a centred hero with a serif headline. Anything else falls back to modern.
  const STYLE_KEYS = ['modern', 'signature'];
  document.documentElement.dataset.style = STYLE_KEYS.includes(design?.styleKey) ? design.styleKey : 'modern';
  // Scroll effects: "gentle" fades sections in as they scroll into view. Anything else (or a visitor who asked their device for less motion) means no effect at all.
  const SCROLL_EFFECT_KEYS = ['off', 'gentle'];
  const scrollEffects = SCROLL_EFFECT_KEYS.includes(design?.scrollEffects) ? design.scrollEffects : 'off';
  document.documentElement.dataset.scroll = scrollEffects;

  applyDesignNames(design);

  const pageId = currentPageId();
  applyPageCopy(siteConfig.pageCopy, pageId);
  applyLanguages(siteConfig.languages, pageId);
  const pageText = pageSeo(siteConfig, pageId);
  applyPages(siteConfig);
  document.title = pageText.title;
  const description = document.querySelector('meta[name="description"]');
  if (description) description.setAttribute('content', pageText.description);

  text('brand-name', business.name);
  renderLogo(business, brand, design?.logoSpot);
  renderBackground(design?.background);
  renderHeroCards(services);
  text('footer-name', business.name);
  text('contact-business-name', business.name);
  text('business-type', business.type);
  text('service-area', business.serviceArea || 'Serving the local area');
  text('hero-eyebrow', brand.eyebrow);
  renderHeadline(brand.headline);
  text('hero-subheadline', brand.subheadline);
  text('primary-cta', brand.primaryCta || 'Request a Quote');
  text('header-cta', brand.primaryCta || 'Request a Quote');
  text('secondary-cta', brand.secondaryCta || 'View Services');
  text('contact-area', business.serviceArea ? `Serving ${business.serviceArea}.` : '');
  text('about-heading', about?.heading);
  text('about-body', about?.body);

  const serviceGrid = $('service-grid');
  if (serviceGrid) {
    serviceGrid.innerHTML = '';
    const asked = Number(serviceGrid.dataset.limit);
    const limit = Number.isInteger(asked) && asked >= 1 && asked <= 8 ? asked : 8;
    services.slice(0, limit).forEach((service, index) => {
      const article = document.createElement('article');
      article.className = 'service-card';
      const number = document.createElement('span');
      number.textContent = String(index + 1).padStart(2, '0');
      const heading = document.createElement('h3');
      if (pageId === 'services') heading.setAttribute('aria-level', '2'); // on its own page a service comes right under the page's name
      // From Growth up a service can have its own page. Only an address of that one shape is ever used.
      if (typeof service.page === 'string' && /^\/service\/[a-z0-9]+(?:-[a-z0-9]+)*\/$/.test(service.page)) {
        const link = document.createElement('a');
        link.href = service.page;
        link.textContent = service.title || 'Service';
        heading.append(link);
      } else heading.textContent = service.title || 'Service';
      const body = document.createElement('p');
      body.textContent = service.description || '';
      article.append(number, heading, body);
      const photo = document.documentElement.dataset.services === 'tiles' ? tilePhoto(service.title) : '';
      if (photo) article.style.setProperty('--tile-photo', `url("${photo}")`);
      serviceGrid.append(article);
    });
  }

  const trustPoints = $('trust-points');
  if (trustPoints) {
    trustPoints.innerHTML = '';
    (trust?.points || []).slice(0, 6).forEach((point) => {
      const item = document.createElement('span');
      item.textContent = point;
      trustPoints.append(item);
    });
  }

  renderGallery(gallery);
  renderReviews(reviews);
  renderCreatorLinks(creatorLinks);
  applySeo(business, seo);

  const phone = $('phone-link');
  if (phone) {
    if (business.phone) {
      phone.href = `tel:${safeTel(business.phone)}`;
      phone.textContent = `Call ${business.phone}`;
    } else {
      phone.hidden = true;
    }
  }

  const email = $('email-link');
  if (email) {
    if (business.email) {
      email.href = `mailto:${business.email}`;
      email.textContent = `Email ${business.email}`;
    } else {
      email.hidden = true;
    }
  }
}

render();
// After render(), so the cards the script creates are on the page when they are marked.
if (document.documentElement.dataset.scroll === 'gentle') startScrollReveal();
