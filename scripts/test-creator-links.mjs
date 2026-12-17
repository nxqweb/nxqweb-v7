// Offline test for "links on the site" (owner plan 2026-12-08: creators need videos, shop, booking and social links). Chain: setup form (src/pages/ClientPortal.tsx)
// -> report line "Links to show on the site (optional)" -> planner (plan.creator_links) -> builder (site.config.js creatorLinks) -> template (templates/business-v2).
// The REAL parser (supabase/functions/_shared/creator-links.mjs) and the template's REAL safeLink() run here. LINKS_ROOT lets the control run test a broken copy.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const root = path.resolve(process.env.LINKS_ROOT || ".");
const load = (p) => import(pathToFileURL(path.join(root, p)).href);
const L = await load("supabase/functions/_shared/creator-links.mjs");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const app = read("templates/business-v2/app.js");
const html = read("templates/business-v2/index.html");
const css = read("templates/business-v2/styles.css");
const planner = read("supabase/functions/prepare-build-plan/index.ts");
const builder = read("supabase/functions/build-business-website/index.ts");
const portal = read("src/pages/ClientPortal.tsx");
const brief = read("src/lib/websiteBrief.ts");

// ---- the parser
const good = L.parseCreatorLinks("My YouTube - https://youtube.com/@me\nBook a call - https://calendly.com/me\nShop - https://me.myshopify.com\nInstagram - instagram.com/me\nhttps://example.com/page");
check("good links parse with the right kind and a host-based label when none is given", good.length === 5 && good[0].kind === "Watch" && good[1].kind === "Book" && good[2].kind === "Shop" && good[3].kind === "Follow" && good[3].url === "https://instagram.com/me" && good[4].label === "example.com" && good[4].kind === "Link");
check("http is upgraded to https and other schemes are refused", L.safeHttpsUrl("http://example.com/a") === "https://example.com/a" && ["javascript:alert(1)", "data:text/html,hi", "mailto:a@b.com", "tel:555", "ftp://example.com", "file:///etc/passwd", "//example.com"].every((u) => L.safeHttpsUrl(u) === ""));
check("passwords in the address, IP addresses, localhost and one-word hosts are refused", ["https://user:pw@example.com", "https://127.0.0.1/x", "https://10.0.0.1", "https://localhost/x", "https://intranet/x", "https://[::1]/x", "https://exa mple.com"].every((u) => L.safeHttpsUrl(u) === ""));
check("loopback-style names and explicit ports are refused", ["https://evil.localhost/x", "https://a.b.internal", "https://printer.local/", "https://nas.lan/", "https://example.com:8080/x"].every((u) => L.safeHttpsUrl(u) === ""));
check("text after the address, or a dash with no spaces, does not lose the link", L.parseCreatorLinks("Merch store - https://me.myshopify.com (new drop)")[0]?.url === "https://me.myshopify.com/" && L.parseCreatorLinks("Merch store - https://me.myshopify.com (new drop)")[0]?.label === "Merch store" && L.parseCreatorLinks("Label\u2014https://example.com")[0]?.url === "https://example.com/" && L.parseCreatorLinks("Shop - instagram.com/me")[0]?.url === "https://instagram.com/me");
check("an address longer than 300 characters is refused", L.safeHttpsUrl(`https://example.com/${"a".repeat(300)}`) === "");
check("the kind comes from the host only, never from the rest of the address", L.linkKind("evil.com") === "Link" && L.linkKind("notyoutube.com") === "Link" && L.linkKind("m.youtube.com") === "Watch" && L.parseCreatorLinks("x - https://evil.com/youtube.com")[0].kind === "Link");
check("a stored kind is never trusted: it is recomputed from the address", L.normalizeCreatorLinks([{ label: "a", url: "https://evil.example.com", kind: "Book" }])[0].kind === "Link");
check("labels with tags or addresses in them are dropped", L.normalizeCreatorLinks([{ label: "<b>hi</b>", url: "https://example.com" }, { label: "see https://x.com", url: "https://example.org" }, { label: "ok", url: "https://example.net" }]).map((i) => i.label).join() === "ok");
check("storage is capped at eight links too, not just the parser", L.normalizeCreatorLinks(Array.from({ length: 12 }, (_, i) => ({ label: `L${i}`, url: `https://site${i}.example.com` }))).length === 8);
check("at most eight links, duplicates removed", L.parseCreatorLinks(Array.from({ length: 12 }, (_, i) => `L${i} - https://site${i}.example.com`).join("\n")).length === 8 && L.parseCreatorLinks("a - https://example.com\nb - https://example.com").length === 1);
check("the colon stand-in round-trips an address through the report", (() => { const rep = L.creatorLinksReportText("Me - https://youtube.com/@me"); return !rep.includes(":") && L.parseCreatorLinks(rep)[0].url === "https://youtube.com/@me"; })());
check("junk input gives no links and never throws", [null, undefined, 5, {}, "", "\n\n", "no address here"].every((v) => L.parseCreatorLinks(v).length === 0) && [null, "x", 5, {}, [null, 3, "x"]].every((v) => L.normalizeCreatorLinks(v).length === 0));
check("no links means nothing at all is added to the site config", JSON.stringify(L.creatorLinksConfigExtra([])) === "{}" && L.creatorLinksConfigExtra(good).creatorLinks.items.length === 5);
check("an unlabelled address cannot smuggle a script label", L.parseCreatorLinks("<script>alert(1)</script> - https://example.com").length === 0);

// ---- wiring: label, planner, builder, form, report
check("the planner reads the same label the form writes, and puts the links into the plan", brief.includes(`"${L.CREATOR_LINKS_LABEL}"`) && /creator_links:\s*parseCreatorLinks\(setupField\(setupFields, CREATOR_LINKS_LABEL\)\)/.test(planner));
check("the builder writes creatorLinks into the site config", /\.\.\.creatorLinksConfigExtra\(buildPlan\.creator_links\)/.test(builder));
check("both report builders write the links, and the saved report fills the box again", (portal.match(/creatorLinksReportText\(creatorLinksText\)/g) || []).length === 2 && /setCreatorLinksText\(getSetupReportValue\(setupFields, CREATOR_LINKS_LABEL\)/.test(portal));
check("the setup form has the box, and its label points at it", /htmlFor="creator-links"/.test(portal) && /<textarea id="creator-links"/.test(portal) && /setCreatorLinksText\(event\.target\.value\)/.test(portal));

// ---- the template
check("the page ships with the links section hidden", /id="creator-links"[^>]*\shidden>/.test(html) && /id="creator-links-grid"/.test(html) && /\.links-section\[hidden\]/.test(css));
check("the template renders the links from siteConfig.creatorLinks", /creatorLinks, reviews \} = siteConfig/.test(app) && /renderCreatorLinks\(creatorLinks\);/.test(app));
check("links open safely: new tab, noopener noreferrer nofollow, text only", /a\.target = '_blank'/.test(app) && /a\.rel = 'noopener noreferrer nofollow'/.test(app) && /name\.textContent = item\.label/.test(app) && !/innerHTML = (?!'')/.test(app.slice(app.indexOf("function renderCreatorLinks"), app.indexOf("function renderCreatorLinks") + 1400)));
const fn = (app.match(/function safeLink\(item\) \{[\s\S]*?\n\}\n/) || [""])[0];
const safeLink = fn ? new Function(`${fn}; return safeLink;`)() : () => "missing";
check("the template re-checks every link: https only, no passwords, no IPs, label needed, unknown kinds become Link", safeLink({ label: "a", url: "https://example.com" })?.href === "https://example.com/" && ["javascript:alert(1)", "http://example.com", "https://u:p@example.com", "https://127.0.0.1/", "https://localhost/", "https://a.internal/", "https://example.com:8080/", "data:text/html,x", "not a url"].every((u) => safeLink({ label: "a", url: u }) === null) && safeLink({ label: "  ", url: "https://example.com" }) === null && safeLink({ label: "a", url: "https://example.com", kind: "<img>" }).kind === "Link" && safeLink(null) === null);
check("the gentle reveal also covers the link cards", /\.links-grid > \*/.test(app));
check("the cards have a focus style and a signature-style rule", /\.link-card:hover, \.link-card:focus-visible/.test(css) && /\[data-style="signature"\] \.link-card/.test(css));

if (failures) { console.log(`\n${failures} check(s) failed.`); process.exit(1); }
console.log("\nAll creator links checks passed.");
