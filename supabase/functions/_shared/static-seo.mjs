// The REAL title, description, share tags, structured data and headline written into the saved page itself, not only by the browser (audit finding F3, docs/TIER_PROMISE_AUDIT_2026-12.md).
// Before this, index.html shipped with the placeholder title "Terium-Business Site", a generic description and "Your Business", and app.js filled in the real text after the page loaded. Search engines that
// run scripts get there eventually; link previews (chat apps, social networks), crawlers that do not run scripts, and the first paint all saw the placeholders.
// Pure functions: no network, no environment, no logging. The builder uses them through the parked patch docs/drafts/function-patches/build-business-website.static-seo.patch; nothing calls this file yet.
// Safety: every value is flattened to plain text, cut to size and HTML-escaped; the structured data is JSON with "<" escaped so it can never close its own tag; and every change needs its anchor text to
// exist EXACTLY ONCE in the template. If the template changes and an anchor is missing, that part is skipped and reported instead of guessed at, and the build never fails because of it.

import { cleanHours, localBusinessData, localBusinessScript } from "./local-seo.mjs";

// The placeholders in templates/business-v1/index.html (a test pins each one, so a template edit cannot silently turn this off).
export const ANCHORS = Object.freeze({
  title: "<title>Terium-Business Site</title>",
  description: '<meta name="description" content="Local business website managed by Terium Web." />',
  brandName: '<span id="brand-name">Your Business</span>',
  footerName: '<strong id="footer-name">Your Business</strong>',
  eyebrow: '<p class="eyebrow" id="hero-eyebrow">Local business</p>',
  headline: '<h1 id="hero-headline">Clear services. <em>Simple next steps.</em></h1>',
  subheadline: '<p class="hero-subheadline" id="hero-subheadline">A local business website managed by Terium Web, with clear information and an easy way to get in touch.</p>',
  cardMain: '<div class="visual-card visual-card-main" id="hero-card-main"><span>01</span><strong>Clear services</strong><small>Plain, modern, easy-to-scan presentation.</small></div>',
  cardAlt: '<div class="visual-card visual-card-alt" id="hero-card-alt"><span>02</span><strong>Simple next steps</strong><small>Easy paths from interest to contact.</small></div>',
});

const once = (html, needle) => html.split(needle).length === 2;
const flat = (value, max) => [...String(value ?? "")].map((ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? " " : ch)).join("").replace(/\s+/g, " ").trim().slice(0, max);
const esc = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
// Same shortening as the template's own script, so the saved page and the finished page say the same thing.
const shorten = (value, max) => {
  const text = flat(value, 2000);
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > 40 ? cut.slice(0, space) : cut).replace(/[,.;:\s]+$/, "")}\u2026`;
};

// The facts the page needs, from the site config the builder is about to write (see build-business-website's buildSiteConfig). Missing parts become empty strings (and are skipped).
export function staticSeoFacts(config) {
  const c = config && typeof config === "object" ? config : {};
  const business = c.business && typeof c.business === "object" ? c.business : {};
  const brand = c.brand && typeof c.brand === "object" ? c.brand : {};
  const seo = c.seo && typeof c.seo === "object" ? c.seo : {};
  // The business's own saved facts (draft migration 44). Absent on every site built before that, and then nothing below changes.
  const local = business.local && typeof business.local === "object" ? business.local : null;
  return {
    seoEnabled: seo.enabled !== false,
    title: seo.title, description: seo.description,
    businessName: business.name, phone: business.phone, email: business.email, serviceArea: business.serviceArea,
    ...(local ? { local: { website: local.website, customersVisit: local.customersVisit === true, address: local.address, byAppointment: local.byAppointment === true, hours: cleanHours(local.hours) } } : {}),
    eyebrow: brand.eyebrow, headline: brand.headline, subheadline: brand.subheadline,
    services: (Array.isArray(c.services) ? c.services : []).filter((service) => service && typeof service === "object" && service.title).slice(0, 2).map((service) => ({ title: service.title, description: service.description })),
  };
}

// Returns { html, applied: [names], skipped: [{ part, reason }] }. Anything that is not a string is returned unchanged.
export function applyStaticSeo(html, facts) {
  if (typeof html !== "string") return { html, applied: [], skipped: [{ part: "all", reason: "not text" }] };
  const f = facts && typeof facts === "object" ? facts : {};
  let out = html;
  const applied = [];
  const skipped = [];
  const swap = (part, anchor, replacement) => {
    if (replacement === null) { skipped.push({ part, reason: "no value" }); return; }
    if (!once(out, anchor)) { skipped.push({ part, reason: "anchor not found exactly once" }); return; }
    out = out.replace(anchor, () => replacement);
    applied.push(part);
  };
  const text = (value, max) => { const t = flat(value, max); return t ? esc(t) : null; };
  const title = text(f.title, 70);
  const description = text(f.description, 160);
  const name = text(f.businessName, 120);
  const headline = text(f.headline, 140);
  const eyebrow = text(f.eyebrow, 120);
  const subheadline = text(f.subheadline, 300);

  swap("title", ANCHORS.title, title === null ? null : `<title>${title}</title>`);
  // The description anchor also carries the share tags and the structured data, so a page with SEO switched off gets only the plain description.
  let head = description === null ? null : `<meta name="description" content="${description}" />`;
  if (head !== null && f.seoEnabled !== false) {
    const shareTitle = title ?? name;
    const lines = [head, '<meta property="og:type" content="website" />'];
    if (shareTitle) lines.push(`<meta property="og:title" content="${shareTitle}" />`);
    lines.push(`<meta property="og:description" content="${description}" />`);
    if (name) lines.push(`<meta property="og:site_name" content="${name}" />`);
    // Opening hours and the address are marked up only on a page that also SHOWS them (facts.showLocal, set for the contact page), because search engines want both to match.
    const local = f.local && typeof f.local === "object" ? f.local : {};
    const shown = f.showLocal === true ? { address: local.address, customersVisit: local.customersVisit, hours: local.hours, byAppointment: local.byAppointment } : {};
    const data = localBusinessData({ name: f.businessName, description: flat(f.description, 160), url: local.website, phone: f.phone, email: f.email, serviceArea: f.serviceArea, ...shown })
      ?? { "@context": "https://schema.org", "@type": "LocalBusiness", description: flat(f.description, 160) };
    lines.push(`<script type="application/ld+json" id="nxq-ld">${localBusinessScript(data)}</script>`);
    head = lines.join("\n    ");
  }
  swap("description", ANCHORS.description, head);
  swap("brandName", ANCHORS.brandName, name === null ? null : `<span id="brand-name">${name}</span>`);
  swap("footerName", ANCHORS.footerName, name === null ? null : `<strong id="footer-name">${name}</strong>`);
  swap("eyebrow", ANCHORS.eyebrow, eyebrow === null ? null : `<p class="eyebrow" id="hero-eyebrow">${eyebrow}</p>`);
  swap("headline", ANCHORS.headline, headline === null ? null : `<h1 id="hero-headline">${headline}</h1>`);
  swap("subheadline", ANCHORS.subheadline, subheadline === null ? null : `<p class="hero-subheadline" id="hero-subheadline">${subheadline}</p>`);
  // The two decorative hero cards show the business's own first two services (with one service the second card is hidden), exactly as the template's script does.
  const services = (Array.isArray(f.services) ? f.services : []).filter((service) => service && typeof service === "object" && flat(service.title, 40));
  const card = (id, number, service) => `<div class="visual-card visual-card-${id === "hero-card-main" ? "main" : "alt"}" id="${id}"><span>${number}</span><strong>${esc(shorten(service.title, 40))}</strong><small>${esc(shorten(service.description, 90))}</small></div>`;
  swap("cardMain", ANCHORS.cardMain, services[0] ? card("hero-card-main", "01", services[0]) : null);
  swap("cardAlt", ANCHORS.cardAlt, services[1] ? card("hero-card-alt", "02", services[1]) : services[0] ? '<div class="visual-card visual-card-alt" id="hero-card-alt" hidden><span>02</span><strong></strong><small></small></div>' : null);
  return { html: out, applied, skipped };
}

function decode(base64) {
  const binary = atob(String(base64).replace(/\s/g, ""));
  return new TextDecoder().decode(Uint8Array.from(binary, (character) => character.charCodeAt(0)));
}
function encode(text) {
  const bytes = new TextEncoder().encode(text);
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

// The builder moves templates around as base64 text. This writes the real page text into such a file (after the existing static options such as "hide from search" and "light mode" have been
// applied by site-options.mjs) and says what it did. Returns { base64, seo: { applied, skipped } }; the same base64 comes back when nothing changed.
export function applyStaticSeoToBase64(base64, facts) {
  const original = decode(base64);
  const seo = applyStaticSeo(original, facts);
  return { base64: seo.html === original ? base64 : encode(seo.html), seo: { applied: seo.applied, skipped: seo.skipped } };
}
