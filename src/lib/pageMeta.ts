// Per-page tab titles, the canonical address and the "keep out of search" hint for the main app. Applied once per page load (src/main.tsx) before
// anything renders; a page that knows better (a store, the info pages, a booking page with the business name, the not-found page) overrides it afterwards.
// Pure title logic + small DOM writers, no imports (so offline Node tests can load it). The brand words are passed in from appConfig by src/main.tsx,
// so a brand rename changes every title at once.
export type BrandNames = { product: string; company: string };

export function normalizePath(pathname: string): string {
  const path = String(pathname || "/").split(/[?#]/)[0] || "/";
  const trimmed = path.length > 1 ? path.replace(/\/+$/, "") || "/" : path;
  return trimmed === "/index.html" ? "/" : trimmed;
}

const exactTitles: Record<string, (b: BrandNames) => string> = {
  "/": (b) => `${b.product} by ${b.company} | Premium Managed Websites`,
  "/plans": (b) => `Plans and pricing | ${b.product}`,
  "/examples": (b) => `Example websites | ${b.product}`,
  "/why": (b) => `Why Terium | ${b.product}`,
  "/website-check": (b) => `Check your website for free | ${b.product}`,
  "/web-link": (b) => `Web Link: one page for every company on the job | ${b.company}`,
  "/portal": (b) => `Portal | ${b.product}`,
  "/portal/login": (b) => `Log in | ${b.product}`,
  "/portal/signup": (b) => `Create your account | ${b.product}`,
  "/portal/join": (b) => `Join a team | ${b.product}`,
  "/portal/check-email": (b) => `Check your email | ${b.product}`,
  "/portal/forgot-password": (b) => `Forgot your password | ${b.product}`,
  "/portal/reset-password": (b) => `Choose a new password | ${b.product}`,
  "/client": (b) => `Your portal | ${b.product}`,
  "/owner": (b) => `Owner portal | ${b.product}`,
  // Pages a client's own customers see: no platform brand in the tab.
  "/store/request": () => "Customer request",
  "/store/checkout": () => "Checkout",
  // The same pages on a client's own website.
  "/shop": () => "Shop",
  "/shop/request": () => "Customer request",
  "/shop/checkout": () => "Checkout",
  "/book": () => "Book an appointment",
};

// Every signed-in page says its own name first: in a row of browser tabs, in the history and to a screen reader, "Your store" seventeen times over is no help. scripts/test-page-meta.mjs fails for a page without one.
const pageNames: Record<string, string> = {
  "/client/attention": "Attention map", "/client/business": "Your website", "/client/business/analytics": "Website analytics", "/client/business/changes": "Website changes",
  "/client/business/funnel": "Lead funnel", "/client/business/leads": "Leads", "/client/business/locations": "Locations", "/client/business/reports": "Website reports",
  "/client/business/seo": "SEO", "/client/design": "Design", "/client/domain": "Domain", "/client/files": "Files", "/client/health": "Website health", "/client/help": "Help", "/client/history": "What we did",
  "/client/journey": "Your journey", "/client/notifications": "Notifications", "/client/rewards": "Rewards", "/client/security-privacy": "Security and privacy",
  "/client/commerce": "Your store", "/client/commerce/catalog": "Catalog", "/client/commerce/categories": "Categories", "/client/commerce/content": "Store website content",
  "/client/commerce/images": "Product photos", "/client/commerce/import": "Bring in a spreadsheet", "/client/commerce/inventory": "Inventory", "/client/commerce/live": "Live store",
  "/client/commerce/orders": "Orders", "/client/commerce/places": "Stock by location", "/client/commerce/preview": "Store preview", "/client/commerce/products": "Products",
  "/client/commerce/readiness": "Store readiness", "/client/commerce/requests": "Customer requests", "/client/commerce/setup": "Store setup", "/client/commerce/tutorial": "Store tutorial",
  "/client/commerce/usage": "Store usage",
  "/owner/automation-health": "Automation health", "/owner/backgrounds": "Backgrounds", "/owner/billing": "Client billing", "/owner/client-lifecycle": "Pause or cancel a client",
  "/owner/client-products": "Products per client", "/owner/commerce": "Client stores", "/owner/commerce-builds": "Storefront builds", "/owner/commerce-reviews": "Commerce clients",
  "/owner/commerce-usage": "Commerce usage", "/owner/deployments": "Builds and deployments", "/owner/exceptions": "Exceptions", "/owner/files": "Client files", "/owner/growth": "Growth",
  "/owner/launch-readiness": "Launch readiness", "/owner/login": "Owner log in", "/owner/netlify-budget": "Build limit", "/owner/outreach-card": "Outreach card",
  "/owner/plan-changes": "Plan changes", "/owner/preview-requests": "Preview requests", "/owner/product-families": "Product families", "/owner/production-launches": "Production launches",
  "/owner/production-status": "Production status", "/owner/providers": "Provider health", "/owner/ready-to-open": "Ready to open", "/owner/receptionist": "AI receptionist (owner)", "/owner/web-link": "Web Link (owner)",
  "/owner/sales": "Sales", "/owner/security": "Security", "/owner/store-look": "Store look", "/owner/storefront-provisioning": "Storefront provisioning",
};

// Longest prefix wins.
const prefixTitles: Array<[string, (b: BrandNames) => string]> = [
  ["/client/booking", (b) => `Appointment requests | ${b.product}`],
  ["/client/today", (b) => `Today | ${b.product}`],
  ["/client/members", (b) => `Members | ${b.product}`],
  ["/client/assistant", (b) => `Site assistant | ${b.product}`],
  ["/client/receptionist", (b) => `Receptionist | ${b.product}`],
  ["/client/summary", (b) => `Summary | ${b.product}`],
  ["/client/google", (b) => `Google and local search | ${b.product}`],
  ["/client/reviews", (b) => `Reviews | ${b.product}`],
  ["/client/account", (b) => `Your account | ${b.product}`],
  ["/client/shield", (b) => `Shield | ${b.product}`],
  ["/client/team", (b) => `Team | ${b.product}`],
  ["/client/billing", (b) => `Billing | ${b.product}`],
  ["/client/settings", (b) => `Settings | ${b.product}`],
  ["/client/commerce", (b) => `Your store | ${b.product}`],
  ["/client/business", (b) => `Your website | ${b.product}`],
  ["/client/", (b) => `Your portal | ${b.product}`],
  ["/link", (b) => `Web Link | ${b.product}`],
  ["/owner/", (b) => `Owner portal | ${b.product}`],
  ["/book/", () => "Book an appointment"],
  ["/store/", () => "Store"],
];

export function pageTitleFor(pathname: string, brand: BrandNames): string {
  const path = normalizePath(pathname);
  const exact = exactTitles[path];
  if (exact) return exact(brand);
  if (Object.hasOwn(pageNames, path)) return `${pageNames[path]} | ${brand.product}`;
  const match = prefixTitles.filter(([prefix]) => path.startsWith(prefix)).sort((a, b) => b[0].length - a[0].length)[0];
  return match ? match[1](brand) : exactTitles["/"](brand);
}

// Signed-in areas and one-off account pages are not for search engines.
export function isPrivatePath(pathname: string): boolean {
  const path = normalizePath(pathname);
  return path.startsWith("/client") || path.startsWith("/owner") || /^\/link(\/|$)/.test(path) || (path.startsWith("/portal/") && path !== "/portal/login" && path !== "/portal/signup") || path === "/store/checkout" || path === "/shop/checkout" || /^\/store\/[^/]+\/checkout$/.test(path);
}

function setMeta(name: string, content: string | null) {
  let tag = document.head.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  if (content === null) { tag?.remove(); return; }
  if (!tag) { tag = document.createElement("meta"); tag.name = name; document.head.appendChild(tag); }
  tag.content = content;
}

export function setNoIndex(on: boolean) {
  setMeta("robots", on ? "noindex" : null);
}

export function applyPageMeta(brand: BrandNames, location: Pick<Location, "pathname" | "origin"> = window.location) {
  const path = normalizePath(location.pathname);
  document.title = pageTitleFor(path, brand);
  // The canonical address is this page on the host that served it (never a hard-coded old host).
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) { link = document.createElement("link"); link.rel = "canonical"; document.head.appendChild(link); }
  link.href = `${location.origin}${path === "/" ? "/" : path}`;
  setNoIndex(isPrivatePath(path));
}
