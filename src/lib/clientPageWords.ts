// The words of a client's online store and booking page for readers that never run scripts: many AI assistants, link previews and simple search robots.
// Built from the same public data the page itself loads, and cleaned by the same rules, so it can never say more than a visitor sees. Used by
// netlify/edge-functions/public-words.ts. Pure functions, no network.
import { metaDescription, profileFromRow, socialHref, telHref, mailtoHref } from "./storeProfile.ts";
import { dedupeProfile, websiteFromRow } from "./storeWebsiteContent.ts";
import { formatMoney, priceSummary, productImages, productInStock, saleInfo, type StoreProduct } from "./storeCatalog.ts";
import { safe, type PageWords } from "./pageWords.ts";

export const maxProductsInWords = 200;
const maxProductsInFacts = 50;
const text = (value: unknown, max = 2000) => (typeof value === "string" ? value.split("\u0000").join("").trim().slice(0, max) : "");
const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const paragraphs = (value: string) => value.split(/\n+/).map((line) => line.trim()).filter(Boolean).map((line) => `<p>${safe(line)}</p>`).join("");
const part = (heading: string, body: string) => (body ? `<h2>${safe(heading)}</h2>${body}` : "");
const link = (href: string, label: string) => `<a href="${safe(href)}">${safe(label)}</a>`;
// "<" is written as \u003c so a product name can never close the script tag.
const facts = (data: unknown) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;
const share = (values: [string, string][]) => values.filter(([, value]) => value).map(([name, value]) => `<meta property="${name}" content="${safe(value)}" />`).join("");
const main = (address: string) => (address ? `<link rel="canonical" href="${safe(address)}" />` : "");
// No address: the page is being shown on a client's own website (/shop or /book there), which has its own main address. Then none of ours is named.

// What stands in the page when there is nothing to show (switched off, unknown address): no words of anybody, and search engines are told to leave it out.
export const emptyPage = (kind: "store" | "book", known: boolean): PageWords => ({
  title: kind === "store" ? "Store" : "Book an appointment", description: "", words: "", head: known ? `<meta name="robots" content="noindex" />` : "",
});

export function storeWords(storeRow: unknown, profileRow: unknown, contentRow: unknown, address: string, moreRows: unknown = null): PageWords | null {
  const store = record(record(storeRow).store);
  const name = text(store.name, 200);
  if (!name) return null;
  const currency = /^[A-Za-z]{3}$/.test(text(store.currency)) ? text(store.currency).toUpperCase() : "USD";
  // A big store sends its first products in full; more of them come in short form (moreRows), and shelf.total is how many there really are.
  const first = record(storeRow).products;
  const rows = Array.isArray(first) ? first : [];
  const seen = new Set(rows.map((row) => record(row).id));
  const more = (Array.isArray(moreRows) ? moreRows : []).map(record).filter((row) => row.id && !seen.has(row.id)).map((row) => ({ ...row, short_description: row.text }));
  const products = [...rows, ...more].filter((row) => text(record(row).name)).slice(0, maxProductsInWords)
    .map((row) => ({ ...(row as StoreProduct), variants: Array.isArray(record(row).variants) ? (row as StoreProduct).variants : [] }));
  const total = Math.max(products.length, Math.trunc(Number(record(record(storeRow).shelf).total)) || 0);
  const website = websiteFromRow(contentRow);
  const profile = dedupeProfile(profileFromRow(profileRow), website);
  const phone = website.phone || (telHref(profile.contactPhone) ? profile.contactPhone.trim() : "");
  const email = website.email || (mailtoHref(profile.contactEmail) ? profile.contactEmail.trim() : "");
  const social = website.social.length ? website.social : socialHref(profile.socialUrl) ? [{ label: "Follow us", href: socialHref(profile.socialUrl) }] : [];
  const about = website.story?.body || profile.about;

  const list = products.map((product) => {
    const price = priceSummary(product);
    const sale = saleInfo(product);
    const cost = `${price.varies ? "From " : ""}${formatMoney(price.from, currency)}${sale.onSale ? `, was ${formatMoney(Number(product.compare_at_price), currency)}` : ""}${productInStock(product) ? "" : ". Sold out"}`;
    const options = product.variants.length > 1 ? `<p>Options: ${safe(product.variants.map((variant) => text(variant.title, 100)).filter(Boolean).join(", "))}</p>` : "";
    return `<h3>${safe(text(product.name, 200))}</h3><p>${safe(cost)}</p>${paragraphs(text(product.description, 1000) || text(product.short_description, 400))}${options}`;
  }).join("");
  const contact = [phone && `<li>Phone: ${link(telHref(phone), phone)}</li>`, email && `<li>Email: ${link(mailtoHref(email), email)}</li>`, ...social.map((item) => `<li>${link(item.href, item.label)}</li>`)].filter(Boolean).join("");
  const words = [
    `<h1>${safe(name)}</h1>`,
    paragraphs(website.announcement),
    website.message ? `${website.message.heading ? `<h2>${safe(website.message.heading)}</h2>` : ""}${paragraphs(website.message.body)}` : "",
    website.verse ? `<p>${safe(website.verse.text)} ${safe(website.verse.reference)}</p>${paragraphs(website.verse.note)}` : "",
    part("Products", list && total > products.length ? `${list}<p>And ${total - products.length} more products in the store.</p>` : list),
    part(website.story?.heading || (website.story ? "Our story" : "About us"), paragraphs(about)),
    part("Hours", paragraphs(website.hours)),
    part("Pickup", paragraphs(website.pickup)),
    ...website.policies.map((policy) => part(policy.label, paragraphs(policy.text))),
    part("Contact", contact && `<ul>${contact}</ul>`),
  ].join("");

  const names = products.slice(0, 5).map((product) => text(product.name, 60));
  const description = metaDescription(about || website.message?.body || (names.length ? `Shop ${name} online: ${names.join(", ")}.` : `Shop ${name} online.`));
  const image = products.flatMap((product) => productImages(product))[0] ?? "";
  const head = [
    share([["og:type", "website"], ["og:site_name", name], ["og:title", name], ["og:description", description], ["og:url", address], ["og:image", image]]),
    main(address),
    facts({
      "@context": "https://schema.org",
      "@graph": [
        { "@type": "OnlineStore", name, ...(address ? { url: address } : {}), ...(about ? { description: metaDescription(about, 300) } : {}), ...(phone ? { telephone: phone } : {}), ...(email ? { email } : {}), ...(social.length ? { sameAs: social.map((item) => item.href) } : {}) },
        ...(products.length ? [{
          "@type": "ItemList", name: "Products", numberOfItems: total,
          itemListElement: products.slice(0, maxProductsInFacts).map((product, index) => ({
            "@type": "ListItem", position: index + 1,
            item: {
              "@type": "Product", name: text(product.name, 200), ...(address ? { url: `${address}#product-${encodeURIComponent(text(product.slug, 200))}` } : {}),
              ...(text(product.short_description) || text(product.description) ? { description: metaDescription(text(product.short_description) || text(product.description), 300) } : {}),
              ...(productImages(product).length ? { image: productImages(product) } : {}),
              offers: { "@type": "Offer", price: priceSummary(product).from.toFixed(2), priceCurrency: currency, availability: `https://schema.org/${productInStock(product) ? "InStock" : "OutOfStock"}` },
            },
          })),
        }] : []),
      ],
    }),
  ].join("");
  return { title: name, description, words, head };
}

const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const clock = (time: string) => { const [hour, minute] = time.split(":").map(Number); return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour < 12 || hour === 24 ? "AM" : "PM"}`; };

export function bookingWords(row: unknown, address: string): PageWords | null {
  const page = record(row);
  const name = text(page.display_name, 200);
  if (!name) return null;
  const list = (value: unknown) => (Array.isArray(value) ? value.map(record) : []);
  const services = list(page.services).map((service) => ({ name: text(service.name, 200), minutes: Math.trunc(Number(service.duration_minutes)) || 0 })).filter((service) => service.name);
  const hours = list(page.hours).map((period) => ({ day: Number(period.weekday), start: text(period.start), end: text(period.end) }))
    .filter((period) => days[period.day] && /^\d{2}:\d{2}$/.test(period.start) && /^\d{2}:\d{2}$/.test(period.end)).sort((a, b) => (a.day + 6) % 7 - (b.day + 6) % 7 || a.start.localeCompare(b.start));
  const intro = text(page.intro, 600);
  const timezone = text(page.timezone, 60).replace(/_/g, " ");
  const description = metaDescription(intro || `Request an appointment with ${name}${services.length ? `: ${services.slice(0, 5).map((service) => service.name).join(", ")}` : ""}.`);
  const words = [
    `<h1>${safe(name)}</h1>`,
    paragraphs(intro),
    part("Services", services.length ? `<ul>${services.map((service) => `<li>${safe(service.name)}${service.minutes > 0 ? `, ${service.minutes} minutes` : ""}</li>`).join("")}</ul>` : ""),
    part("Appointment times", hours.length ? `<ul>${hours.map((period) => `<li>${days[period.day]}: ${clock(period.start)} to ${clock(period.end)}</li>`).join("")}</ul>${timezone ? `<p>Times are in the ${safe(timezone)} time zone.</p>` : ""}` : ""),
    part("Cancellation", paragraphs(text(page.cancellation_policy, 2000))),
  ].join("");
  const title = `Book with ${name}`;
  const head = [
    share([["og:type", "website"], ["og:site_name", name], ["og:title", title], ["og:description", description], ["og:url", address]]),
    main(address),
    facts({
      "@context": "https://schema.org", "@type": "LocalBusiness", name, ...(address ? { url: address } : {}), ...(intro ? { description: metaDescription(intro, 300) } : {}),
      ...(services.length ? { hasOfferCatalog: { "@type": "OfferCatalog", name: "Services", itemListElement: services.map((service) => ({ "@type": "Offer", itemOffered: { "@type": "Service", name: service.name } })) } } : {}),
      ...(address ? { potentialAction: { "@type": "ReserveAction", target: address } } : {}),
    }),
  ].join("");
  return { title, description, words, head };
}
