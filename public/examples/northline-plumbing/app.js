import { siteConfig } from './site.config.js';

const $ = (id) => document.getElementById(id);
const text = (id, value) => { const node = $(id); if (node) node.textContent = value || ''; };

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
  const title = seo?.title || business.name;
  const description = seo?.description || '';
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

function renderLogo(business, brand) {
  const mark = firstLetter(business.name);
  text('brand-mark', mark);
  text('about-mark', mark);
  const logo = brand?.logo;
  if (!logo || typeof logo.src !== 'string' || !LOGO_SRC.test(logo.src)) return;
  const headerPlate = $('brand-logo-plate');
  const heroPlate = $('hero-logo-plate');
  const headerImage = $('brand-logo');
  const heroImage = $('hero-logo');
  if (!headerPlate || !heroPlate || !headerImage || !heroImage) return;
  // The logo is only shown once the picture has really loaded; a missing or broken file leaves the letter mark and the normal hero as they were.
  const probe = new Image();
  probe.onload = () => {
    headerImage.src = logo.src;
    heroImage.src = logo.src;
    chooseTone(probe, [headerPlate, heroPlate]);
    headerPlate.hidden = false;
    heroPlate.hidden = false;
    const mark = $('brand-mark');
    if (mark) mark.hidden = true;
    document.querySelector('.hero-visual')?.classList.add('has-logo');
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
    const soft = parseHex(styles.getPropertyValue('--muted'));
    if (!page || !soft) return asked;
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
    for (let step = 0; step <= 40; step += 1) {
      const dim = Math.round((asked + step * 0.01) * 100) / 100;
      if (dim > 0.85) break;
      const mixed = page.map((channel) => Math.round(gray * (1 - dim) + channel * dim));
      // Aim a little above the 4.5 minimum: real pictures are uneven, so a flat estimate needs some margin.
      if (contrastRatio(mixed, soft) >= 5) return dim;
    }
    return 0.85;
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

function render() {
  const { business, brand, services = [], trust, about, seo, design, site, gallery, reviews } = siteConfig;
  const allowedThemes = new Set(['midnight_blue', 'charcoal_gold', 'forest_emerald', 'royal_violet', 'navy_gold', 'warm_earth', 'fresh_green', 'bold_red', 'soft_pastel', 'ocean_blue']);
  const themeKey = allowedThemes.has(design?.themeKey) ? design.themeKey : 'midnight_blue';
  document.documentElement.dataset.theme = themeKey;
  applyColorMode(design);
  if (site?.smoothScroll === false) document.documentElement.dataset.smooth = 'off';

  document.title = seo?.title || `${business.name} | Local Services`;
  const description = document.querySelector('meta[name="description"]');
  if (description) description.setAttribute('content', seo?.description || brand.subheadline || '');

  text('brand-name', business.name);
  renderLogo(business, brand);
  renderBackground(design?.background);
  renderHeroCards(services);
  text('footer-name', business.name);
  text('contact-business-name', business.name);
  text('business-type', business.type);
  text('service-area', business.serviceArea || 'Serving the local area');
  text('hero-eyebrow', brand.eyebrow);
  text('hero-headline', brand.headline);
  text('hero-subheadline', brand.subheadline);
  text('primary-cta', brand.primaryCta || 'Request a Quote');
  text('header-cta', brand.primaryCta || 'Request a Quote');
  text('secondary-cta', brand.secondaryCta || 'View Services');
  text('about-heading', about?.heading);
  text('about-body', about?.body);

  const serviceGrid = $('service-grid');
  if (serviceGrid) {
    serviceGrid.innerHTML = '';
    services.slice(0, 8).forEach((service, index) => {
      const article = document.createElement('article');
      article.className = 'service-card';
      const number = document.createElement('span');
      number.textContent = String(index + 1).padStart(2, '0');
      const heading = document.createElement('h3');
      heading.textContent = service.title || 'Service';
      const body = document.createElement('p');
      body.textContent = service.description || '';
      article.append(number, heading, body);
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
