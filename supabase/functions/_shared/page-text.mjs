// The words of a client's website, written into the saved page itself: services, about, strengths, area, phone and email, reviews and links.
// Why: the template's script fills these in after the page opens. Google runs scripts; the crawlers behind ChatGPT and Claude were measured not to, so they saw an empty services list.
// The template's script still runs and writes the same words again, so visitors see no difference (scripts/manual/page-text-e2e.mjs compares the two in a real browser).
// Pure functions: no network, no environment, no logging. Every value is flattened, cut and escaped. An element that is not on the page exactly once is skipped and reported, never guessed at.
import { normalizeCreatorLinks } from "./creator-links.mjs";
import { normalizeReviews } from "./reviews.mjs";
import { applyMainAddress, applySharePicture } from "./search-files.mjs";
import { applyPlaceLinks } from "./extra-pages.mjs";
import { isServicePath } from "./service-pages.mjs";

const record = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : {});
const list = (value) => (Array.isArray(value) ? value : []);
const flat = (value, max = 2000) => [...String(value ?? "")].map((ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? " " : ch)).join("").replace(/\s+/g, " ").trim().slice(0, max);
const esc = (value, max) => flat(value, max).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const firstLetter = (name) => (flat(name).match(/[\p{L}\p{N}]/u)?.[0] ?? "N").toUpperCase();
const without = (attributes, name) => attributes.replace(new RegExp(`\\s${name}(="[^"]*")?(?=\\s|$)`), "");

// config: the same object the builder writes to site.config.js. Returns { html, applied: [ids], skipped: [ids that are on the page more than once] }.
export function applyPageText(html, config) {
  if (typeof html !== "string") return { html, applied: [], skipped: [] };
  const c = record(config);
  const business = record(c.business);
  const brand = record(c.brand);
  const about = record(c.about);
  const applied = [];
  const skipped = [];
  let out = html;

  // Parts differ per page, so an id that is not here is simply not for this page.
  const edit = (id, change) => {
    const count = out.split(`id="${id}"`).length - 1;
    if (count === 0) return;
    const pattern = new RegExp(`<([a-z][a-z0-9]*)((?:\\s[^>]*)?\\sid="${id}"[^>]*)>([\\s\\S]*?)</\\1>`);
    if (count !== 1 || !pattern.test(out)) { skipped.push(id); return; }
    out = out.replace(pattern, (_all, tag, attributes, inner) => { const [nextAttributes, nextInner] = change(attributes, inner); return `<${tag}${nextAttributes}>${nextInner}</${tag}>`; });
    applied.push(id);
  };
  const setText = (id, value, max) => { const text = esc(value, max); if (text) edit(id, (attributes) => [attributes, text]); };
  const setHtml = (id, inner) => { if (inner) edit(id, (attributes) => [attributes, inner]); };
  // A section holds other sections' tags, so only its opening tag is touched.
  const showSection = (id) => { out = out.replace(new RegExp(`<section([^>]*\\sid="${id}"[^>]*)>`), (_all, attributes) => `<section${without(attributes, "hidden")}>`); };

  if (flat(business.name)) {
    setText("contact-business-name", business.name);
    for (const id of ["brand-mark", "about-mark"]) setText(id, firstLetter(business.name));
  }
  setText("business-type", business.type);
  setText("service-area", business.serviceArea);
  if (flat(business.serviceArea)) setText("contact-area", `Serving ${flat(business.serviceArea)}.`);
  for (const id of ["primary-cta", "header-cta"]) setText(id, brand.primaryCta);
  setText("secondary-cta", brand.secondaryCta);
  setText("about-heading", about.heading);
  setText("about-body", about.body, 6000);
  setHtml("trust-points", list(record(c.trust).points).slice(0, 6).map((point) => esc(point)).filter(Boolean).map((point) => `<span>${point}</span>`).join(""));

  const services = list(c.services).map(record).filter((service) => flat(service.title));
  if (services.length) {
    edit("service-grid", (attributes) => {
      const asked = Number(/data-limit="(\d+)"/.exec(attributes)?.[1]);
      const limit = Number.isInteger(asked) && asked >= 1 && asked <= 8 ? asked : 8;
      return [attributes, services.slice(0, limit).map((service, index) => `<article class="service-card"><span>${String(index + 1).padStart(2, "0")}</span><h3>${isServicePath(service.page) ? `<a href="${service.page}">${esc(service.title)}</a>` : esc(service.title)}</h3><p>${esc(service.description)}</p></article>`).join("")];
    });
  }

  // Without a phone or an email the button is hidden, exactly as the script does, so nobody reads "Call now" with no number behind it.
  const contact = (id, value, href, label) => edit(id, (attributes, inner) => (flat(value) ? [attributes.replace(/\shref="[^"]*"/, () => ` href="${esc(href)}"`), esc(label)] : [`${without(attributes, "hidden")} hidden`, inner]));
  contact("phone-link", business.phone, `tel:${flat(business.phone).replace(/[^0-9+]/g, "")}`, `Call ${flat(business.phone)}`);
  contact("email-link", business.email, `mailto:${flat(business.email)}`, `Email ${flat(business.email)}`);

  const reviews = normalizeReviews(record(c.reviews).items);
  if (reviews.length && out.includes('id="reviews-grid"')) {
    setText("reviews-heading", record(c.reviews).title, 80);
    setHtml("reviews-grid", reviews.map((review) => `<figure class="review-card"><blockquote>${esc(review.quote)}</blockquote><figcaption>${esc(review.detail ? `${review.name}, ${review.detail}` : review.name)}</figcaption></figure>`).join(""));
    showSection("reviews");
  }
  const links = normalizeCreatorLinks(record(c.creatorLinks).items);
  if (links.length && out.includes('id="creator-links-grid"')) {
    setText("creator-links-heading", record(c.creatorLinks).title, 80);
    setHtml("creator-links-grid", links.map((link) => `<a class="link-card" href="${esc(link.url)}" target="_blank" rel="noopener noreferrer nofollow"><span>${esc(link.kind)}</span><strong>${esc(link.label)}</strong></a>`).join(""));
    showSection("creator-links");
  }
  return { html: out, applied, skipped };
}

const decode = (base64) => new TextDecoder().decode(Uint8Array.from(atob(String(base64).replace(/\s/g, "")), (c) => c.charCodeAt(0)));
// The last step for a saved page: the words above, links to town and location pages (extra-pages.mjs), then the page's main address and the picture for shared links (search-files.mjs). Running it again changes nothing.
// pictures: settings that name the client's pictures, when config does not have them yet (the builder); the finished settings file has them itself.
export function finishPage(html, config, { origin, path, listed, links, pictures = config }) {
  const words = applyPageText(html, config);
  return { html: applySharePicture(applyMainAddress(applyPlaceLinks(words.html, links), origin, path, { listed }), origin, pictures, { listed }), applied: words.applied, skipped: words.skipped };
}
// The same in the base64 form the builder moves files around in.
export function finishPageBase64(base64, config, facts) {
  const original = decode(base64);
  const { html, applied, skipped } = finishPage(original, config, facts);
  if (html === original) return { base64, applied, skipped };
  let binary = "";
  for (const byte of new TextEncoder().encode(html)) binary += String.fromCharCode(byte);
  return { base64: btoa(binary), applied, skipped };
}
