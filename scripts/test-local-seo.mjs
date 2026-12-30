// Offline test: the business details written for search engines (supabase/functions/_shared/local-seo.mjs) and the opening hours and address on the contact page of client sites.
// Proves the code, not Google: whether Google shows the details is up to Google.
import fs from "node:fs";
import { cleanHours, hoursForPeople, httpsUrl, localBusinessData, localBusinessScript, openingHoursSpecification, VISIT_ANCHOR, visitSectionHtml } from "../supabase/functions/_shared/local-seo.mjs";
import { staticSeoFacts } from "../supabase/functions/_shared/static-seo.mjs";
import { staticSeoForPage } from "../supabase/functions/_shared/multi-page.mjs";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const read = (file) => fs.readFileSync(file, "utf8");
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const week = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, start: "09:00", end: "17:00" }));
const facts = (extra = {}) => ({
  name: "Oak Ridge Tree Service", description: "Tree work in Chico.", url: "https://oakridge.example", phone: "(555) 010-2000", email: "hello@example.com", serviceArea: "Chico, California",
  customersVisit: true, address: { line: "12 Main St", city: "Chico", region: "CA", postal: "95926", country: "us" }, hours: week, ...extra,
});

// ---- opening hours
check("days with the same hours are grouped, with full day names and 24-hour times", same(openingHoursSpecification(week), [{ "@type": "OpeningHoursSpecification", dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"], opens: "09:00", closes: "17:00" }]));
check("a lunch break gives two periods on that day", openingHoursSpecification([{ weekday: 1, start: "13:00", end: "17:00" }, { weekday: 1, start: "08:00", end: "12:00" }]).map((x) => x.opens).join() === "08:00,13:00");
check("midnight closing is written 23:59 (there is no 24:00 in the standard)", openingHoursSpecification([{ weekday: 6, start: "18:00", end: "24:00" }])[0].closes === "23:59");
check("bad, backwards, repeated and out-of-range rows are dropped, never guessed", same(cleanHours([{ weekday: 1, start: "9:00", end: "17:00" }, { weekday: 7, start: "09:00", end: "17:00" }, { weekday: 2, start: "17:00", end: "09:00" }, { weekday: 3, start: "24:00", end: "24:00" }, { weekday: 4, start: "09:00", end: "10:00" }, { weekday: 4, start: "09:00", end: "10:00" }, null, "x"]), [{ weekday: 4, start: "09:00", end: "10:00" }]) && same(cleanHours("nope"), []));
check("for people the week starts on Monday, closed days say Closed, and unknown hours show nothing", (() => { const w = hoursForPeople([...week, { weekday: 6, start: "10:30", end: "12:00" }]); return w.length === 7 && w[0].day === "Monday" && w[0].text === "9 AM to 5 PM" && w[5].text === "10:30 AM to noon" && w[6].day === "Sunday" && w[6].text === "Closed" && hoursForPeople([]).length === 0; })());
check("open all day reads as one plain phrase", hoursForPeople([{ weekday: 0, start: "00:00", end: "24:00" }])[6].text === "Open all day");

// ---- the data block
const full = localBusinessData(facts());
check("a business customers visit gets its full address, hours, phone, link and area", full.address.streetAddress === "12 Main St" && full.address.postalCode === "95926" && full.address.addressCountry === "US" && full.openingHoursSpecification.length === 1 && full.telephone === "(555) 010-2000" && full.url === "https://oakridge.example/" && full.areaServed === "Chico, California");
const travels = localBusinessData(facts({ customersVisit: false }));
check("a business that travels to its customers NEVER gets its street or postal code written out (it is often a home)", !("streetAddress" in travels.address) && !("postalCode" in travels.address) && travels.address.addressLocality === "Chico" && !JSON.stringify(travels).includes("Main St"));
check("street needs a clear yes: anything other than true counts as no", !JSON.stringify(localBusinessData(facts({ customersVisit: "true" }))).includes("Main St") && !JSON.stringify(localBusinessData(facts({ customersVisit: undefined }))).includes("Main St"));
check("by appointment only: no opening hours, because a walk-in would find nobody", !("openingHoursSpecification" in localBusinessData(facts({ byAppointment: true }))));
check("missing facts are left out, not empty; no name means no block at all", same(Object.keys(localBusinessData({ name: "A" })), ["@context", "@type", "name"]) && localBusinessData({}) === null && localBusinessData(null) === null);
check("there is no way to get a star rating or a review into the block", (() => { const text = JSON.stringify(localBusinessData({ ...facts(), rating: 5, aggregateRating: { ratingValue: 5 }, review: [{}], reviews: [{}] })); return !/rating|review/i.test(text); })());
check("only plain public https links are used", httpsUrl("http://a.example") === "" && httpsUrl("javascript:alert(1)") === "" && httpsUrl("https://user:pw@a.example") === "" && httpsUrl("https://localhost") === "" && httpsUrl("https://a.example/x") === "https://a.example/x" && same(localBusinessData(facts({ sameAs: ["https://maps.app.goo.gl/x", "https://maps.app.goo.gl/x", "ftp://no"] })).sameAs, ["https://maps.app.goo.gl/x"]));
check("no value can close the script tag", !localBusinessScript(localBusinessData(facts({ name: "</script><script>alert(1)</script>" }))).includes("</"));

// ---- the client website
const config = (local) => ({ business: { name: "Oak Ridge Tree Service", phone: "(555) 010-2000", email: "hello@example.com", serviceArea: "Chico, California", ...(local ? { local } : {}) }, seo: { title: "Oak Ridge", description: "Tree work in Chico." }, services: [] });
const local = { website: "https://oakridge.example", customersVisit: true, address: facts().address, hours: week, byAppointment: false };
const pages = Object.fromEntries(["home", "services", "about", "contact"].map((id) => [id, read(`templates/business-v2/${id === "home" ? "index" : id}.html`)]));
const block = (html) => JSON.parse(/id="nxq-ld">([\s\S]*?)<\/script>/.exec(html)[1]);
const contact = staticSeoForPage(pages.contact, staticSeoFacts(config(local)), "contact");
check("the placeholder exists once on the contact page and on no other page", pages.contact.split(VISIT_ANCHOR).length === 2 && ["home", "services", "about"].every((id) => !pages[id].includes('id="visit"')));
check("the contact page SHOWS the hours and address and marks up the same ones", contact.applied.includes("visit") && contact.html.includes("<dt>Monday</dt><dd>9 AM to 5 PM</dd>") && contact.html.includes("<address>12 Main St<br />Chico, CA 95926</address>") && !/id="visit"[^>]*hidden/.test(contact.html) && block(contact.html).openingHoursSpecification.length === 1 && block(contact.html).address.streetAddress === "12 Main St");
check("pages that do not show hours or address do not mark them up either", ["home", "services", "about"].every((id) => { const b = block(staticSeoForPage(pages[id], staticSeoFacts(config(local)), id).html); return !b.address && !b.openingHoursSpecification && b.url === "https://oakridge.example/"; }));
check("a site WITHOUT saved facts keeps the section hidden and says nothing new", (() => { const r = staticSeoForPage(pages.contact, staticSeoFacts(config()), "contact"); return r.html.includes(VISIT_ANCHOR) && !r.applied.includes("visit") && r.skipped.length === 0 && same(Object.keys(block(r.html)), ["@context", "@type", "name", "description", "telephone", "email", "areaServed"]); })());
check("facts with nothing to show leave the section hidden", visitSectionHtml({ hours: [], customersVisit: false, address: facts().address }) === "" && visitSectionHtml(null) === "");
check("by appointment shows one plain line instead of hours", /By appointment<\/dt><dd>Please contact us/.test(visitSectionHtml({ byAppointment: true, hours: week })) && !visitSectionHtml({ byAppointment: true, hours: week }).includes("Monday"));
check("hostile address text is escaped", !visitSectionHtml({ customersVisit: true, address: { line: "<img src=x onerror=alert(1)>", city: "A&B" } }).includes("<img") && visitSectionHtml({ customersVisit: true, address: { line: "1 A St", city: "A&B" } }).includes("A&amp;B"));
check("a changed template is reported and never fails the build", staticSeoForPage(pages.contact.replace(VISIT_ANCHOR, ""), staticSeoFacts(config(local)), "contact").skipped.some((s) => s.part === "visit"));

// ---- controls: the checks above can fail
const source = read("supabase/functions/_shared/local-seo.mjs");
check("PLANTED BUG caught: the street rule is what keeps a home address private (the guard is in the source, twice)", (source.match(/f\.customersVisit === true && flat\(a\./g) || []).length === 2);

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll local SEO checks passed (offline).");
process.exit(failures ? 1 : 0);
