// A finished client site from an AI designer design, put together with the builder's own functions (build-business-website does the same with a real plan). Used by the tests and by
// scripts/manual/ai-designer-samples.mjs. Returns { "index.html": text, ..., "site.config.js": text } plus the list of template files the site needs beside them.
import fs from "node:fs";
import { planSections, siteOptionsFrom } from "../../supabase/functions/_shared/ai-designer.mjs";
import { designConfig, applyDesign, finishDesign, fontFilesFor, sceneFilesFor } from "../../supabase/functions/_shared/design-mixer.mjs";
import { filesFor, PAGE_FILES, pagesConfig, stripDisabledLinks } from "../../supabase/functions/_shared/multi-page.mjs";
import { applyPageCopyToHtml, normalizePageCopy, pageCopyConfigExtra } from "../../supabase/functions/_shared/page-copy.mjs";
import { applyStaticOptions, normalizeSiteOptions } from "../../supabase/functions/_shared/site-options.mjs";
import { applySections, sectionFilesFor } from "../../supabase/functions/_shared/site-sections.mjs";

export const TEMPLATE = "templates/business-v2";
export function sampleSite(design, facts, { logo = "", contact = { phone: "(555) 010-2000", email: "hello@example.com" }, pageIds = ["home", "services", "about", "contact"] } = {}) {
  const options = { ...normalizeSiteOptions(finishDesign({ ...siteOptionsFrom(design), seo: true, smooth_scroll: true }, { businessName: facts.name, businessType: facts.type })), theme_key: "midnight_blue" };
  const words = normalizePageCopy(design.copy); const { copy } = design; const files = {};
  for (const id of pageIds) {
    const page = stripDisabledLinks(applyDesign(applyStaticOptions(fs.readFileSync(`${TEMPLATE}/${PAGE_FILES[id]}`, "utf8"), options), options, id), pageIds, id).html;
    const worded = applyPageCopyToHtml(page, id, words);
    files[PAGE_FILES[id]] = applySections(worded.html, id, planSections(design));
  }
  files["site.config.js"] = `export const siteConfig = ${JSON.stringify({
    schemaVersion: "nxq-business-v2", business: { name: facts.name, type: facts.type, serviceArea: facts.area, ...contact },
    brand: { eyebrow: copy.eyebrow, headline: copy.headline, subheadline: copy.subheadline, primaryCta: copy.button, secondaryCta: "View Services", ...(logo ? { logo: { src: logo, showName: true } } : {}) },
    services: copy.services.map((s) => ({ title: s.name, description: s.text })), trust: { points: copy.strengths }, about: { heading: words.aboutHeading || `About ${facts.name}`, body: copy.about },
    pages: pagesConfig(pageIds), leadCapture: { enabled: true, endpoint: "https://example.com/x", formKey: "x" }, ...pageCopyConfigExtra(words),
    design: { themeKey: "midnight_blue", colorMode: options.color_mode, logoSpot: options.logo_spot, styleKey: options.site_style, ...designConfig(options.design) },
  })};\n`;
  const { shared } = filesFor(pageIds);
  return { files, needs: [...shared, ...fontFilesFor(options.design), ...sceneFilesFor(options.design), ...sectionFilesFor(design.sections)], options };
}
