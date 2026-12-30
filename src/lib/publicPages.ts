// What a search engine, an AI assistant or a link preview reads BEFORE any script runs. vite.config.ts writes one small file per public page from this list: its title, its
// description, all the words of the page (taken from the page itself, see src/lib/pageWords.ts) and links to the other pages. Visitors with scripts never see it.
// The titles and headlines must be the ones the pages show themselves; scripts/test-public-pages.mjs checks that.
import { putWords, safe } from "./pageWords.ts";
import { webLinkOn } from "./webLinkConfig.ts";
import { websiteCheckOn } from "./websiteCheckConfig.ts";

export type PublicPage = { path: string; title: string; heading: string; description: string };

export const publicPages: PublicPage[] = [
  { path: "/", title: "Terium Web by Terium | Premium Managed Websites", heading: "Your website should work as hard as your business.", description: "Terium Web by Terium builds premium managed websites for businesses of every size, with client portals, hosting, updates, SEO foundations, and ongoing improvement support." },
  { path: "/plans", title: "Plans and pricing | Terium Web", heading: "Terium Web service levels and plans", description: "Four clear service levels, from a polished managed site to a custom growth system." },
  { path: "/examples", title: "Example websites | Terium Web", heading: "Example websites", description: "See what a website built and managed by Terium Web could look like." },
  { path: "/why", title: "Why Terium | Terium Web", heading: "Why Terium", description: "Six reasons to let Terium build and look after your website, what we never promise, and when we are not the right choice." },
  ...(websiteCheckOn ? [{ path: "/website-check", title: "Check your website for free | Terium Web", heading: "Check your website", description: "Type your web address and get a short list in plain words: what is fine, what to fix, and how." }] : []),
  ...(webLinkOn ? [{ path: "/web-link", title: "Web Link: one page for every company on the job | Terium", heading: "Terium Web Link", description: "One shared page for every company on the same job: what has to arrive, who has to show up, what is late and what that holds up." }] : []),
  { path: "/about", title: "About Terium Web | Terium Web", heading: "About Terium Web", description: "Terium Web builds and looks after premium websites for businesses, and keeps them part of an active system after launch." },
  { path: "/contact", title: "Contact | Terium Web", heading: "Contact", description: "Questions, privacy requests, or want to talk about your website? Email us." },
  { path: "/privacy", title: "Privacy Policy | Terium Web", heading: "Privacy Policy", description: "This page explains, in plain words, what Terium Web collects, why, who helps us handle it, and the choices you have." },
  { path: "/terms", title: "Terms of Service | Terium Web", heading: "Terms of Service", description: "These terms describe the agreement between you and Terium Web when you use our managed website service." },
];

export function pageHtml(shell: string, page: PublicPage, words: string, address: string | null = null): string {
  const links = publicPages.filter((other) => other.path !== page.path).map((other) => `<li><a href="${other.path}">${safe(other.path === "/" ? "Home" : other.heading)}</a></li>`).join("");
  // The home page's file also answers every address without a file of its own, so it never claims a main address here; the app sets that itself.
  const main = address && page.path !== "/" ? `<link rel="canonical" href="${address}${page.path}" />` : "";
  // The picture for shared links and who is behind the site need a full address, so they are there on the real domain only.
  const picture = address ? `<meta property="og:image" content="${address}/share.jpg" /><meta property="og:image:width" content="1200" /><meta property="og:image:height" content="630" /><meta name="twitter:card" content="summary_large_image" />` : "";
  const about = address ? `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "Organization", name: "Terium", url: `${address}/`, logo: `${address}/app-icon.png` }).replace(/</g, "\\u003c")}</script>` : "";
  const share = [["og:type", "website"], ["og:title", page.title], ["og:description", page.description]].map(([name, value]) => `<meta property="${name}" content="${safe(value)}" />`).join("");
  return putWords(shell, { title: page.title, description: page.description, words: `${words}<h2>More pages</h2><ul>${links}</ul><noscript><p>Buttons and forms on this site need JavaScript.</p></noscript>`, head: `${share}${picture}${main}${about}` });
}

// A test address on the hosting company's own domain is not something to hand to search engines, so the page list is only offered on a real domain.
export function realAddress(address: string | undefined): string | null {
  const url = (address || "").trim().replace(/\/+$/, "");
  return /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}$/i.test(url) && !/\.netlify\.app$/i.test(url) ? url : null;
}

export function robotsTxt(address: string | null): string {
  return `User-agent: *\nDisallow: /owner\nDisallow: /client\n${address ? `\nSitemap: ${address}/sitemap.xml\n` : ""}`;
}

export function sitemapXml(address: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${publicPages.map((page) => `  <url><loc>${address}${page.path}</loc></url>`).join("\n")}\n</urlset>\n`;
}

// Which code is live. The owner's "Your own website" card and the daily saved-version check read it. Anything unexpected is left out, never passed on.
export function versionJson(env: Record<string, string | undefined>): string {
  const commit = /^[0-9a-f]{40}$/.test(env.COMMIT_REF || "") ? env.COMMIT_REF : null;
  const branch = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/.test(env.BRANCH || "") ? env.BRANCH : null;
  const repository = /github\.com[/:]([A-Za-z0-9-]+\/[A-Za-z0-9._-]+?)(?:\.git)?\/?$/.exec(env.REPOSITORY_URL || "")?.[1] ?? null;
  return `${JSON.stringify({ commit, branch, repository })}\n`;
}
