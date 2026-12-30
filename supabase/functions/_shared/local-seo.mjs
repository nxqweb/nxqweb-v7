// The details Google and other search engines read about a local business: name, phone, address or service area, opening hours and links, as schema.org LocalBusiness data.
// Pure functions: no network, no environment, no logging. Used by static-seo.mjs (client websites) and made to be used by any other page the builders write (location pages).
//
// Rules kept here (checked 2026-12-22 against Google Search Central "Local business structured data" and the review snippet page):
//  * Only facts the business gave us. A missing fact is left out, never guessed.
//  * NEVER star ratings or reviews: Google ignores and can penalize a business marking up reviews of itself.
//  * A street address is written only when customers visit it. A business that travels to its customers (often run from a home) shows its service area instead.
//  * Hours marked up here must also be readable on the page (templates/business-v2 shows them on the contact page).

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const CLOCK = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

const flat = (value, max) => [...String(value ?? "")].map((ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? " " : ch)).join("").replace(/\s+/g, " ").trim().slice(0, max);

// Only a plain public https address is ever written into a page.
export function httpsUrl(value) {
  const text = flat(value, 500);
  try {
    const url = new URL(text);
    return url.protocol === "https:" && !url.username && !url.password && url.hostname.includes(".") ? url.toString() : "";
  } catch { return ""; }
}

// Opening periods as [{ weekday: 0-6 (0 = Sunday), start: "09:00", end: "17:00" }]. "24:00" is allowed as an end (midnight). Bad rows are dropped, the rest is sorted, repeats are removed.
export function cleanHours(value) {
  const seen = new Set();
  return (Array.isArray(value) ? value : [])
    .map((row) => (row && typeof row === "object" ? { weekday: Number(row.weekday), start: String(row.start ?? "").slice(0, 5), end: String(row.end ?? "").slice(0, 5) } : null))
    .filter((row) => row && Number.isInteger(row.weekday) && row.weekday >= 0 && row.weekday <= 6 && CLOCK.test(row.start) && (CLOCK.test(row.end) || row.end === "24:00") && row.start < row.end)
    .filter((row) => { const key = `${row.weekday} ${row.start} ${row.end}`; if (seen.has(key)) return false; seen.add(key); return true; })
    .sort((a, b) => a.weekday - b.weekday || a.start.localeCompare(b.start))
    .slice(0, 28);
}

// Days with the same times are grouped, which is how Google's own examples look. A closing time of midnight is written 23:59 (schema.org has no 24:00).
export function openingHoursSpecification(hours) {
  const groups = new Map();
  for (const row of cleanHours(hours)) {
    const key = `${row.start} ${row.end}`;
    if (!groups.has(key)) groups.set(key, { days: [], opens: row.start, closes: row.end === "24:00" ? "23:59" : row.end });
    groups.get(key).days.push(DAY_NAMES[row.weekday]);
  }
  return [...groups.values()].map((group) => ({ "@type": "OpeningHoursSpecification", dayOfWeek: group.days, opens: group.opens, closes: group.closes }));
}

const clockWords = (time) => {
  if (time === "24:00" || time === "00:00") return "midnight";
  if (time === "12:00") return "noon";
  const [hour, minute] = time.split(":").map(Number);
  return `${hour % 12 || 12}${minute ? `:${String(minute).padStart(2, "0")}` : ""} ${hour < 12 ? "AM" : "PM"}`;
};
// The same hours for people: seven lines, Monday first, "Closed" where there is no opening. An empty list means "we do not know", so nothing is shown.
export function hoursForPeople(hours) {
  const rows = cleanHours(hours);
  if (rows.length === 0) return [];
  return [1, 2, 3, 4, 5, 6, 0].map((weekday) => {
    const periods = rows.filter((row) => row.weekday === weekday);
    return { day: DAY_NAMES[weekday], text: periods.length ? periods.map((row) => (row.start === "00:00" && row.end === "24:00" ? "Open all day" : `${clockWords(row.start)} to ${clockWords(row.end)}`)).join(", ") : "Closed" };
  });
}

// facts: { name, description, url, phone, email, serviceArea, customersVisit, address: { line, city, region, postal, country }, hours, byAppointment, sameAs: [urls] }
// Returns the data object, or null when there is no business name (nothing worth saying).
// hours are left out for a business that only works by appointment, because "open" would not be true for someone who walks in.
export function localBusinessData(facts) {
  const f = facts && typeof facts === "object" ? facts : {};
  const name = flat(f.name, 120);
  if (!name) return null;
  const data = { "@context": "https://schema.org", "@type": "LocalBusiness", name };
  const put = (key, value) => { if (value && (!Array.isArray(value) || value.length)) data[key] = value; };
  put("description", flat(f.description, 750));
  put("url", httpsUrl(f.url));
  put("telephone", flat(f.phone, 40));
  put("email", flat(f.email, 120));
  const a = f.address && typeof f.address === "object" ? f.address : {};
  const city = flat(a.city, 100); const region = flat(a.region, 100);
  if (city || region) {
    const address = { "@type": "PostalAddress" };
    if (f.customersVisit === true && flat(a.line, 200)) address.streetAddress = flat(a.line, 200);
    if (city) address.addressLocality = city;
    if (region) address.addressRegion = region;
    if (f.customersVisit === true && flat(a.postal, 20)) address.postalCode = flat(a.postal, 20);
    address.addressCountry = /^[A-Za-z]{2}$/.test(flat(a.country, 2)) ? flat(a.country, 2).toUpperCase() : "US";
    data.address = address;
  }
  put("areaServed", flat(f.serviceArea, 160));
  if (f.byAppointment !== true) put("openingHoursSpecification", openingHoursSpecification(f.hours));
  put("sameAs", [...new Set((Array.isArray(f.sameAs) ? f.sameAs : []).map(httpsUrl).filter(Boolean))].slice(0, 12));
  return data;
}

// The data as text that is safe inside a <script type="application/ld+json"> tag: "<" is escaped so no value can ever close the tag.
export const localBusinessScript = (data) => JSON.stringify(data).replace(/</g, "\\u003c").replace(new RegExp("\\u2028", "g"), "\\u2028").replace(new RegExp("\\u2029", "g"), "\\u2029");

const esc = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
// The empty, hidden placeholder on the contact page of templates/business-v2 (a test keeps the two equal).
export const VISIT_ANCHOR = '<section class="section-shell visit-section" id="visit" hidden></section>';
// Opening hours and the address as real page text, so visitors and search engines read the same thing. Returns "" when there is nothing to show (the placeholder then stays hidden).
// local: { hours, byAppointment, customersVisit, address: { line, city, region, postal } }
export function visitSectionHtml(local) {
  const l = local && typeof local === "object" ? local : {};
  const blocks = [];
  const lines = l.byAppointment === true ? [{ day: "By appointment", text: "Please contact us to set a time." }] : hoursForPeople(l.hours);
  if (lines.length) blocks.push(`        <div class="visit-block"><h2>Opening hours</h2><dl class="visit-hours">${lines.map((row) => `<dt>${row.day}</dt><dd>${row.text}</dd>`).join("")}</dl></div>`);
  const a = l.address && typeof l.address === "object" ? l.address : {};
  const street = flat(a.line, 200);
  if (l.customersVisit === true && street) {
    const place = [[flat(a.city, 100), flat(a.region, 100)].filter(Boolean).join(", "), flat(a.postal, 20)].filter(Boolean).join(" ");
    blocks.push(`        <div class="visit-block"><h2>Where to find us</h2><address>${[street, place].filter(Boolean).map(esc).join("<br />")}</address></div>`);
  }
  return blocks.length ? `<section class="section-shell visit-section" id="visit" aria-label="Opening hours and address">\n${blocks.join("\n")}\n      </section>` : "";
}
