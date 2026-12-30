// The real words of Terium's own public pages. The build (vite.config.ts) and scripts/test-public-pages.mjs open each page's own code, without a browser, and keep its headings,
// paragraphs, lists and links. Nothing is typed a second time, so the words a search engine or an AI assistant reads can never say something else than the page.
import react from "@vitejs/plugin-react";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { wordsFromMarkup } from "../../src/lib/pageWords.ts";

const pages: Record<string, { file: string; name: string; props?: Record<string, string> }> = {
  "/": { file: "PublicHome", name: "PublicHome" },
  "/plans": { file: "PublicPlans", name: "PublicPlans" },
  "/examples": { file: "PublicExamples", name: "PublicExamples" },
  "/why": { file: "PublicWhy", name: "PublicWhy" },
  "/web-link": { file: "PublicWebLink", name: "PublicWebLink" },
  "/website-check": { file: "WebsiteCheck", name: "WebsiteCheck" },
  ...Object.fromEntries(["about", "contact", "privacy", "terms"].map((slug) => [`/${slug}`, { file: "PublicInfoPage", name: "PublicInfoPage", props: { slug } }])),
};

export async function publicPageWords(paths: string[], mode = "production"): Promise<Record<string, string>> {
  const server = await createServer({ configFile: false, mode, plugins: [react()], server: { middlewareMode: true, hmr: false, watch: null, ws: false }, appType: "custom", logLevel: "error", optimizeDeps: { noDiscovery: true } });
  try {
    const words: Record<string, string> = {};
    for (const path of paths) {
      const page = pages[path];
      if (!page) throw new Error(`No page file is known for ${path}: add it to scripts/lib/public-page-words.ts.`);
      const module = await server.ssrLoadModule(`/src/pages/${page.file}.tsx`);
      words[path] = wordsFromMarkup(renderToStaticMarkup(createElement(module[page.name] as ComponentType<Record<string, string>>, page.props)));
      if (words[path].length < 300 || !words[path].includes("<h1>")) throw new Error(`Hardly any words were found on ${path}.`);
    }
    return words;
  } finally {
    await server.close();
  }
}
