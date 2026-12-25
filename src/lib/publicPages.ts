// What a search engine or a link preview reads BEFORE any script runs. vite.config.ts writes one small file per public page from this list: its title, its description, its
// headline and links to the other pages. Visitors with scripts never see it: the words sit in a <noscript> block, so the look of the site does not change.
// The titles and headlines must be the ones the pages show themselves; scripts/test-public-pages.mjs checks that. No imports, so the build settings can read this file.
export type PublicPage = { path: string; title: string; heading: string; description: string };

export const publicPages: PublicPage[] = [
  { path: "/", title: "Terium Web by Terium | Premium Managed Websites", heading: "Your website should work as hard as your business.", description: "Terium Web by Terium builds premium managed websites for businesses of every size, with client portals, hosting, updates, SEO foundations, and ongoing improvement support." },
  { path: "/plans", title: "Plans and pricing | Terium Web", heading: "Terium Web service levels and plans", description: "Four clear service levels, from a polished managed site to a custom growth system." },
  { path: "/examples", title: "Example websites | Terium Web", heading: "Example websites", description: "See what a website built and managed by Terium Web could look like." },
  { path: "/about", title: "About Terium Web | Terium Web", heading: "About Terium Web", description: "Terium Web builds and looks after premium websites for businesses, and keeps them part of an active system after launch." },
  { path: "/contact", title: "Contact | Terium Web", heading: "Contact", description: "Questions, privacy requests, or want to talk about your website? Email us." },
  { path: "/privacy", title: "Privacy Policy | Terium Web", heading: "Privacy Policy", description: "This page explains, in plain words, what Terium Web collects, why, who helps us handle it, and the choices you have." },
  { path: "/terms", title: "Terms of Service | Terium Web", heading: "Terms of Service", description: "These terms describe the agreement between you and Terium Web when you use our managed website service." },
];

const safe = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function pageHtml(shell: string, page: PublicPage): string {
  const links = publicPages.filter((other) => other.path !== page.path).map((other) => `<a href="${other.path}">${safe(other.path === "/" ? "Home" : other.heading)}</a>`).join(" ");
  const swap = (html: string, part: RegExp, text: string) => {
    if (!part.test(html)) throw new Error(`index.html changed: ${part} was not found.`);
    return html.replace(part, () => text);
  };
  let html = swap(shell, /<title>[^<]*<\/title>/, `<title>${safe(page.title)}</title>`);
  html = swap(html, /<meta\s+name="description"\s+content="[^"]*"\s*\/>/, `<meta name="description" content="${safe(page.description)}" />`);
  return swap(html, /<div id="root"><\/div>/, `<div id="root"></div>\n    <noscript><h1>${safe(page.heading)}</h1><p>${safe(page.description)}</p><p>This site needs JavaScript for its full pages.</p><p>${links}</p></noscript>`);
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
