// The live preview in the setup wizard: the client's answers so far -> the same site config the builder would write -> the REAL client-site template (templates/business-v2) filled in.
// Pure functions, no network and no page access, so the CI test (scripts/test-setup-wizard.mjs) can compare previewConfig with the builder's own buildSiteConfig and catch drift.
// The template's script never runs here (the portal's security policy allows no inline script), so the page is filled in as text instead; scripts/manual/setup-wizard-e2e.mjs opens
// both versions in a real browser and compares them. Everything the client typed is escaped, and every link in the preview is switched off.
import { getBusinessIndustryPreset, getPresetServiceDescription } from "../../supabase/functions/_shared/business-industry-presets.ts";
import * as defaultCopy from "../../supabase/functions/_shared/business-default-copy.ts";
import { choosePages, stripDisabledLinks } from "../../supabase/functions/_shared/multi-page.mjs";
import { cleanServices } from "../../supabase/functions/_shared/plan-input.mjs";
import { suggestedPages } from "../../supabase/functions/_shared/page-plan.mjs";
import { applyPageCopyToHtml, pageCopyConfigExtra, pageCopyFor } from "../../supabase/functions/_shared/page-copy.mjs";
import { colourModeForBackground, resolveColourMode, themeKeyFromLabel, themeKeyFromStyle } from "../../supabase/functions/_shared/site-options.mjs";
import { applyDesign, finishDesign, type SiteDesign } from "../../supabase/functions/_shared/design-mixer.mjs";
import { applySections, type SiteSection } from "../../supabase/functions/_shared/site-sections.mjs";
import { parseReviews, reviewsConfigExtra } from "../../supabase/functions/_shared/reviews.mjs";
import { creatorLinksConfigExtra, parseCreatorLinks } from "../../supabase/functions/_shared/creator-links.mjs";
import { backgroundOptions, colourThemeOptions, type BackgroundStyle, type ColourMode, type ColourTheme, type LogoSpot, type PlacedLogoSpot, type SiteStyle } from "./websiteBrief.ts";

export type PreviewPageId = "home" | "services" | "about" | "contact";
export const PREVIEW_PAGE_LABELS: Record<PreviewPageId, string> = { home: "Home", services: "Services", about: "About", contact: "Contact" };

export type PreviewAnswers = {
  businessName: string; tierKey: string; industry: string; services: string; locations: string; phone: string; email: string; brandNotes: string; styleDirection: string;
  reviewsText: string; creatorLinksText: string; colourMode: ColourMode; colourTheme: ColourTheme; background: BackgroundStyle; logoSpot: LogoSpot; siteStyle: SiteStyle; design: SiteDesign;
};
// The client's saved (or just picked) logo and background. Addresses come from our own storage or from a file picked in this browser.
export type PreviewBrand = { logoUrl: string; logoTone: "light" | "dark" | ""; logoShowName: boolean; background: "none" | "aurora" | "grid" | "spotlight" | "image"; backgroundUrl: string };
export const NO_PREVIEW_BRAND: PreviewBrand = { logoUrl: "", logoTone: "", logoShowName: true, background: "none", backgroundUrl: "" };

export type PreviewConfig = {
  business: { name: string; type: string; phone: string; email: string; serviceArea: string };
  brand: { eyebrow: string; headline: string; subheadline: string; primaryCta: string; secondaryCta: string };
  services: { title: string; description: string }[];
  trust: { points: string[] };
  about: { heading: string; body: string };
  design: { themeKey: string; colorMode: string; logoSpot: PlacedLogoSpot; styleKey: SiteStyle; mix: SiteDesign };
  reviews?: { title: string; items: { quote: string; name: string; detail?: string }[] };
  creatorLinks?: { title: string; items: { label: string; url: string; kind: string }[] };
  pageCopy?: Record<string, string>;
  sections?: SiteSection[]; // sections made for this business, only on a design from the AI designer
};

const clean = (value: unknown) => (typeof value === "string" ? value.trim() : "");

// Same splitting as prepare-build-plan's listFromText (the test compares the two).
export function listFromAnswer(value: string) {
  return clean(value).split(/\n|,|;|\u2022|\|/g).map((item) => item.trim()).filter(Boolean).slice(0, 24);
}

// The services list as the planner cleans it: the same service twice counts once, links and brackets are left out.
export function servicesFromAnswer(value: string): string[] {
  return cleanServices(listFromAnswer(value));
}

// Before the client typed anything the page still has to look like a page. These are clearly instructions, never invented services.
export const PLACEHOLDER_SERVICES = ["Your first service", "Your second service", "Your third service"];
const PLACEHOLDER_DESCRIPTION = "Type your services in the form and they show up here.";

const themeLabel = (theme: ColourTheme) => colourThemeOptions.find((option) => option.value === theme)?.label ?? "";
const backgroundLabel = (background: BackgroundStyle) => backgroundOptions.find((option) => option.value === background)?.label ?? "";

export function previewConfig(answers: PreviewAnswers): PreviewConfig {
  const businessName = clean(answers.businessName) || "Your business";
  const businessType = clean(answers.industry) || "service business";
  const serviceArea = clean(answers.locations).replace(/\s+/g, " ");
  const goals = clean(answers.brandNotes);
  const services = servicesFromAnswer(answers.services).slice(0, 8);
  const preset = getBusinessIndustryPreset(businessType);
  // The look when the client taps no theme: the same words-to-look rule as the planner's no-AI fallback.
  const themeKey = themeKeyFromLabel(themeLabel(answers.colourTheme)) || themeKeyFromStyle(answers.styleDirection);
  // What the client skipped is mixed here by the planner's own rule, so the preview shows the very mix that gets built.
  const look = finishDesign({ color_mode: colourModeForBackground(answers.colourMode, backgroundLabel(answers.background)), logo_spot: answers.logoSpot, site_style: answers.siteStyle, design: answers.design, mixer: true }, { businessName: clean(answers.businessName), businessType: clean(answers.industry) });
  return {
    business: { name: businessName, type: businessType, phone: clean(answers.phone), email: clean(answers.email), serviceArea },
    brand: {
      eyebrow: preset?.heroEyebrow(serviceArea) || defaultCopy.defaultEyebrow(serviceArea),
      headline: preset?.heroHeadline(businessName) || defaultCopy.defaultHeadline(businessName),
      subheadline: goals || preset?.heroSubheadline || defaultCopy.defaultSubheadline(businessType),
      primaryCta: "Contact us", // what the planner writes on every plan today
      secondaryCta: "View Services",
    },
    services: services.length
      ? services.map((title) => ({ title, description: getPresetServiceDescription(preset, title) || defaultCopy.defaultServiceDescription(title, businessType) }))
      : PLACEHOLDER_SERVICES.map((title) => ({ title, description: PLACEHOLDER_DESCRIPTION })),
    trust: { points: preset?.trustPoints || defaultCopy.defaultTrustPoints(serviceArea) },
    about: { heading: defaultCopy.defaultAboutHeading(businessName), body: goals || preset?.aboutBody(businessName, serviceArea) || defaultCopy.defaultAboutBody(businessName, businessType) },
    design: {
      themeKey,
      colorMode: resolveColourMode(look.color_mode, themeKey),
      logoSpot: look.logo_spot as PlacedLogoSpot,
      styleKey: answers.siteStyle,
      mix: look.design,
    },
    ...reviewsConfigExtra(parseReviews(answers.reviewsText)),
    ...creatorLinksConfigExtra(parseCreatorLinks(answers.creatorLinksText)),
    ...pageCopyConfigExtra(pageCopyFor({ businessType, industry: businessType })),
  };
}

// The pages this client's plan really builds, in menu order (Starter: Home, Services, Contact).
export function previewPages(answers: Pick<PreviewAnswers, "services" | "industry" | "tierKey">): PreviewPageId[] {
  return choosePages(suggestedPages(servicesFromAnswer(answers.services), clean(answers.industry)), answers.tierKey) as PreviewPageId[];
}

// Plain words about what the preview cannot show, so nobody reads more into it than there is.
export function previewNotes(answers: PreviewAnswers, colourNotes: string): string[] {
  const notes: string[] = [];
  if (colourNotes.trim()) notes.push("The colors you described in words go to your team as a note. To see your own color here, pick it under \"My own brand color\".");
  if (answers.design.scene) {
    notes.push("The moving background sets the page colors, light or dark. Your own brand color still shows on the buttons and in the picture.");
    if (answers.background === "gradient" || answers.background === "photo") notes.push("With a moving background, no other background shows behind the page.");
  } else if (answers.background === "gradient" || answers.background === "photo") notes.push("Your background choice goes to your team as a note. To see one here, use the logo and background box in step 4.");
  if ((answers.logoSpot === "header_panel" || answers.logoSpot === "opening_left") && !["", "split", "block"].includes(answers.design.opening)) notes.push("A big logo panel needs the side by side or color block opening. With the opening you picked, your logo sits above the headline.");
  return notes;
}

// ---- Filling the template in ----
const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const firstLetter = (name: string) => (name.match(/[\p{L}\p{N}]/u)?.[0] ?? "N").toUpperCase();
// Same shortening as the template's script.
function shorten(value: string, max: number) {
  const flat = value.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > 40 ? cut.slice(0, space) : cut).replace(/[,.;:\s]+$/, "")}\u2026`;
}
// Same rule as the template's script: which part of the headline the elegant style sets in italic.
function accentSplit(headline: string) {
  const text = headline.trim().replace(/\s+/g, " ");
  const sentences = /^(.*[.!?])\s+(\S.*)$/.exec(text);
  if (sentences && sentences[2].split(" ").length >= 2) return { lead: sentences[1], tail: sentences[2] };
  const words = text.split(" ");
  if (words.length < 6) return null;
  const count = Math.min(5, Math.max(2, Math.round(words.length * 0.5)));
  return { lead: words.slice(0, -count).join(" "), tail: words.slice(-count).join(" ") };
}

export type PreviewTemplate = { pages: Record<PreviewPageId, string>; styles: string; design: string; a11y: string; fonts?: Record<string, string>; scene?: string; sections?: string };

// One page of the client's site as a complete, script-free HTML document. `missing` lists template parts that could not be filled (the test demands none).
export function renderPreviewPage(template: PreviewTemplate, config: PreviewConfig, pageId: PreviewPageId, pages: PreviewPageId[], options: { mode?: "light" | "dark"; brand?: PreviewBrand } = {}) {
  const brand = options.brand ?? NO_PREVIEW_BRAND;
  const { business, design } = config;
  const missing: string[] = [];
  let html = applyDesign(stripDisabledLinks(template.pages[pageId], pages, pageId).html, { logo_spot: design.logoSpot, design: design.mix }, pageId);
  if (config.sections) html = applySections(html, pageId, config.sections);

  // Every edit needs its element to be on the page exactly once. `optional` parts exist only on some pages.
  const element = (id: string, edit: (attributes: string, inner: string) => [string, string], optional = false) => {
    const pattern = new RegExp(`<([a-z][a-z0-9]*)((?:\\s[^>]*)?\\sid="${id}"[^>]*)>([\\s\\S]*?)</\\1>`, "g");
    const found = html.match(pattern)?.length ?? 0;
    if (found !== 1) { if (!(optional && found === 0)) missing.push(id); return; }
    html = html.replace(pattern, (_all, tag: string, attributes: string, inner: string) => { const [nextAttributes, nextInner] = edit(attributes, inner); return `<${tag}${nextAttributes}>${nextInner}</${tag}>`; });
  };
  const setHtml = (id: string, inner: string, optional = false) => element(id, (attributes) => [attributes, inner], optional);
  const setText = (id: string, value: string, optional = false) => setHtml(id, escapeHtml(value), optional);
  const show = (attributes: string) => attributes.replace(/\shidden(?=\s|$)/, "");
  // For parts that hold other blocks: only the opening tag is touched.
  const openTag = (id: string, edit: (attributes: string) => string, optional = false) => {
    const pattern = new RegExp(`<([a-z][a-z0-9]*)((?:\\s[^>]*)?\\sid="${id}"[^>]*?)(\\s?/?)>`, "g");
    const found = html.match(pattern)?.length ?? 0;
    if (found !== 1) { if (!(optional && found === 0)) missing.push(id); return; }
    html = html.replace(pattern, (_all, tag: string, attributes: string, end: string) => `<${tag}${edit(attributes)}${end}>`);
  };
  const home = pageId === "home";

  if (config.pageCopy) html = applyPageCopyToHtml(html, pageId, config.pageCopy).html;

  setText("brand-name", business.name);
  setText("footer-name", business.name);
  setText("brand-mark", firstLetter(business.name));
  setText("contact-business-name", business.name, true);
  setText("header-cta", config.brand.primaryCta);
  setText("about-mark", firstLetter(business.name), !home && pageId !== "about");
  if (home) {
    setText("hero-eyebrow", config.brand.eyebrow);
    const accent = design.styleKey === "signature" ? accentSplit(config.brand.headline) : null;
    setHtml("hero-headline", accent ? `${escapeHtml(accent.lead)} <em>${escapeHtml(accent.tail)}</em>` : escapeHtml(config.brand.headline));
    setText("hero-subheadline", config.brand.subheadline);
    setText("primary-cta", config.brand.primaryCta);
    setText("secondary-cta", config.brand.secondaryCta, !pages.includes("services"));
    setText("business-type", business.type);
    setText("service-area", business.serviceArea || "Serving the local area");
    ([["hero-card-main", "01"], ["hero-card-alt", "02"]] as const).forEach(([id, number], index) => {
      const service = config.services[index];
      element(id, (attributes, inner) => (service
        ? [attributes, `<span>${number}</span><strong>${escapeHtml(shorten(service.title, 40))}</strong><small>${escapeHtml(shorten(service.description, 90))}</small>`]
        : [`${attributes} hidden`, inner]));
    });
    openTag("about-more", (attributes) => (pages.includes("about") ? show(attributes) : attributes), !pages.includes("about"));
  }
  if (home || pageId === "about") {
    setText("about-heading", config.about.heading);
    setText("about-body", config.about.body);
    setHtml("trust-points", config.trust.points.slice(0, 6).map((point) => `<span>${escapeHtml(point)}</span>`).join(""));
  }
  if (home || pageId === "services") {
    element("service-grid", (attributes) => {
      const asked = Number(/data-limit="(\d+)"/.exec(attributes)?.[1]);
      const limit = Number.isInteger(asked) && asked >= 1 && asked <= 8 ? asked : 8;
      return [attributes, config.services.slice(0, limit).map((service, index) => `<article class="service-card"><span>${String(index + 1).padStart(2, "0")}</span><h3>${escapeHtml(service.title)}</h3><p>${escapeHtml(service.description)}</p></article>`).join("")];
    });
  }
  if (pageId === "contact") {
    setText("contact-area", business.serviceArea ? `Serving ${business.serviceArea}.` : "");
    element("phone-link", (attributes, inner) => (business.phone ? [attributes, escapeHtml(`Call ${business.phone}`)] : [`${attributes} hidden`, inner]));
    element("email-link", (attributes, inner) => (business.email ? [attributes, escapeHtml(`Email ${business.email}`)] : [`${attributes} hidden`, inner]));
  }
  if (home && config.creatorLinks) {
    openTag("creator-links", show);
    setText("creator-links-heading", config.creatorLinks.title);
    setHtml("creator-links-grid", config.creatorLinks.items.map((item) => `<a class="link-card"><span>${escapeHtml(item.kind)}</span><strong>${escapeHtml(item.label)}</strong></a>`).join(""));
  }
  if (home && config.reviews) {
    openTag("reviews", show);
    setText("reviews-heading", config.reviews.title);
    setHtml("reviews-grid", config.reviews.items.map((item) => `<figure class="review-card"><blockquote>${escapeHtml(item.quote)}</blockquote><figcaption>${escapeHtml(item.detail ? `${item.name}, ${item.detail}` : item.name)}</figcaption></figure>`).join(""));
  }

  // The logo, where the client asked for it (same rule as the template's script: the elegant style has no side panel, so the big logo goes above the headline).
  if (brand.logoUrl) {
    const { opening } = design.mix;
    const hasPanel = opening ? opening === "split" || opening === "block" : design.styleKey !== "signature";
    const wantsPanel = design.logoSpot === "header_panel" || design.logoSpot === "opening_left";
    const spot = wantsPanel && !hasPanel ? "centered" : design.logoSpot === "behind" && opening === "block" ? "header_panel" : design.logoSpot;
    const source = ` src="${escapeHtml(brand.logoUrl)}"`;
    const plate = (id: string, imageId: string) => {
      openTag(id, (attributes) => `${show(attributes)}${brand.logoTone ? ` data-tone="${brand.logoTone}"` : ""}`);
      openTag(imageId, (attributes) => `${attributes}${source}`);
    };
    if (spot === "footer") plate("footer-logo-plate", "footer-logo");
    else {
      plate("brand-logo-plate", "brand-logo");
      openTag("brand-mark", (attributes) => `${attributes} hidden`);
    }
    if (spot === "badge") plate("logo-badge", "logo-badge-img");
    if (!brand.logoShowName && spot !== "footer") openTag("brand-name", (attributes) => `${attributes} class="sr-only"`);
    if (home && (spot === "header_panel" || spot === "opening_left")) {
      plate("hero-logo-plate", "hero-logo");
      html = html.replace('class="hero-visual"', 'class="hero-visual has-logo"');
      if (spot === "opening_left") html = html.replace('<section class="hero section-shell">', '<section class="hero section-shell" data-logo-side="left">');
    }
    if (home && (spot === "behind" || spot === "centered")) {
      plate("hero-logo-extra", "hero-logo-extra-img");
      html = html.replace('<section class="hero section-shell">', `<section class="hero section-shell" data-logo-spot="${spot}">`);
    }
  }

  const mode = design.colorMode === "both" ? options.mode ?? "dark" : design.colorMode;
  const root = [`data-mode="${mode}"`, `data-theme="${design.themeKey}"`, `data-style="${design.styleKey}"`, 'data-scroll="off"'];
  let background = "";
  if (brand.background === "image" ? brand.backgroundUrl : brand.background !== "none") {
    root.push(`data-bg="${brand.background}"`);
    openTag("site-bg", show);
    // The address may not leave the url("...") it sits in; 0.7 is a readable middle (the real site works the dimming out from the picture itself).
    if (brand.background === "image") background = `:root{--site-bg-image:url("${brand.backgroundUrl.replace(/["\\\n\r<>]/g, encodeURIComponent)}");--site-bg-dim:.7}`;
  }
  if (design.colorMode === "both") element("mode-toggle", (attributes) => [show(attributes), mode === "light" ? "Dark mode" : "Light mode"]);

  // The font files sit next to the real page; here they come from the portal's own copy.
  const fonts = template.design.replace(/\.\/fonts\/([a-z0-9-]+\.woff2)/g, (path, file: string) => template.fonts?.[file] ?? path);
  html = html
    .replace(/<html lang="en"([^>]*)>/, (_all, names: string) => `<html lang="en"${names} ${root.join(" ")}>`)
    .replace(/[ \t]*<script\b[^>]*>[\s\S]*?<\/script>\n?/g, "")
    .replace(/[ \t]*<link rel="stylesheet"[^>]*>\n?/g, "")
    .replace(/(<a\b[^>]*?)\shref="[^"]*"/g, "$1")
    .replace(/(<a\b[^>]*?)\sdata-page="([a-z]+)"/g, (_all, start: string, id: string) => `${start} data-page="${id}"${id === pageId ? ' aria-current="page"' : ""}`)
    // (The moving background plays here as a silent video, and Chrome shows play buttons on any video in a frame without scripts.)
    // The style sheets go in front of the own-color palette, in the same order as on the real page.
    .replace(/(?=[ \t]*<style id="own-(?:background|color)">|<\/head>)/, () => `<style>${template.styles}\n${fonts}\n${template.a11y}\n${config.sections ? template.sections ?? "" : ""}\n${design.mix.scene ? `${template.scene ?? ""}\n.scene-canvas::-webkit-media-controls{display:none!important}` : ""}\n${background}</style>`);
  return { html, missing };
}
