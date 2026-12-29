// Offline test: per-page tab titles, the canonical address, the not-found page and a few small polish fixes from the 2026-12-15 fit audit (C1, C2, C3, D1).
import fs from "node:fs";
import { normalizePath, pageTitleFor, isPrivatePath } from "../src/lib/pageMeta.ts";

let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? ` - ${detail}` : ""}`); if (!ok) failed += 1; };
const read = (f) => fs.readFileSync(f, "utf8");
const b = { product: "Acme-Web", company: "Acme" };

check("paths are normalized (trailing slash, query, hash, /index.html)", normalizePath("/index.html") === "/" && normalizePath("/plans/") === "/plans" && normalizePath("/plans?x=1#y") === "/plans" && normalizePath("/") === "/" && normalizePath("") === "/");
check("the home page keeps the full brand title", pageTitleFor("/", b) === "Acme-Web by Acme | Premium Managed Websites");
check("public pages get their own titles (no more one title for every page)", new Set(["/", "/plans", "/examples", "/portal/login", "/portal/signup"].map((p) => pageTitleFor(p, b))).size === 5);
check("titles use the brand passed in, never a hard-coded name", ["/plans", "/client/booking", "/owner/sales"].every((p) => pageTitleFor(p, b).endsWith("| Acme-Web")));
check("the longest matching prefix wins (booking inside the client area)", pageTitleFor("/client/booking", b).startsWith("Appointment requests") && pageTitleFor("/client/commerce/something-new", b).startsWith("Your store") && pageTitleFor("/client/something-new", b).startsWith("Your portal"));
check("pages a client's own customers see carry no platform brand", ["/book/some-shop", "/store/request", "/store/checkout"].every((p) => !pageTitleFor(p, b).includes("Acme")));
check("signed-in and one-off account pages are kept out of search; public pages are not", isPrivatePath("/client") && isPrivatePath("/owner/sales") && isPrivatePath("/portal/reset-password") && !isPrivatePath("/") && !isPrivatePath("/plans") && !isPrivatePath("/portal/login") && !isPrivatePath("/book/x"));

// Every page behind the login has a name of its own (2026-12-28): the 17 store pages all said "Your store" before.
const routes = [...new Set([...read("src/App.tsx").matchAll(/path === "(\/(?:client|owner)(?:\/[^"]*)?)"/g)].map((m) => m[1]))];
const shared = (titles) => titles.filter((title, i) => titles.indexOf(title) !== i);
const twice = shared(["client", "owner"].flatMap((area) => routes.filter((p) => p.startsWith(`/${area}`)).map((p) => `${area}: ${pageTitleFor(p, b)}`)));
check("no two pages of the portal, or of the owner's side, share a browser title", routes.length > 70 && twice.length === 0, twice.join(", "));
check("control: a page without a name of its own is noticed", shared([pageTitleFor("/client", b), pageTitleFor("/client/something-new", b)]).length === 1);

const html = read("index.html");
const main = read("src/main.tsx");
const app = read("src/App.tsx");
check("index.html no longer points every page at an old host as its canonical address", !/rel="canonical"/.test(html) && !html.includes("nxqwebfinal"));
check("the canonical address is written at run time from the host that served the page", read("src/lib/pageMeta.ts").includes("link.href = `${location.origin}"));
check("main.tsx applies the page meta before rendering, with the brand from appConfig", main.indexOf("applyPageMeta(") > 0 && main.indexOf("applyPageMeta(") < main.indexOf("createRoot(") && main.includes("appConfig.productName"));
check("an unknown address shows a not-found page instead of the home page", app.includes('return <NotFound />;') && app.includes('if (path === "/" || path === "/index.html") return <PublicHome />;'));
check("routes compare a normalized path (a trailing slash no longer falls through)", app.includes("const path = innerPath(normalizePath(window.location.pathname));"));
const notFound = read("src/pages/NotFound.tsx");
check("the not-found page has a main landmark, one heading, links onward and a noindex hint", notFound.includes("<main") && (notFound.match(/<h1>/g) || []).length === 1 && notFound.includes('href="/plans"') && notFound.includes("setNoIndex(true)"));
check("the missing-store page has a heading (audit C3)", read("src/pages/PublicCommerceStorefront.tsx").includes("<h1>Store unavailable</h1>"));
const booking = read("src/pages/ClientBooking.tsx");
check("an account with no business sees why, instead of 'try again' plus a setup form (audit D1)", booking.includes("setNoBusiness(true)") && booking.includes("This account is not linked to a business") && booking.includes("!ready && !noBusiness"));
check("the public booking page tab shows the business name", read("src/pages/PublicBooking.tsx").includes("document.title = `Book with ${page.displayName}`"));
check("the support address lives in one place (appConfig) and the portal reads it from there", !read("src/pages/ClientPortal.tsx").includes("@protonmail.com") && !read("src/components/ClientPortalTopCards.tsx").includes("@protonmail.com") && read("src/components/ClientPortalTopCards.tsx").includes("appConfig.supportEmail"));

console.log(failed ? `\n${failed} page meta check(s) failed.` : "\nAll page meta checks passed.");
process.exit(failed ? 1 : 0);
