import { createClient } from "../_shared/database-client.ts";
import { SignJWT, importPKCS8 } from "npm:jose@6";
import type { DynamicDatabase } from "../_shared/dynamic-database.ts";
import { applyStaticSeoToBase64, staticSeoFacts } from "../_shared/static-seo.mjs";
import { TEMPLATES, applyPageToBase64, choosePages, filesFor, pageIdForFile, pagesConfig, templateFor } from "../_shared/multi-page.mjs";
import { getBusinessIndustryPreset, getPresetServiceDescription } from "../_shared/business-industry-presets.ts";
import { parse as parseScript } from "npm:acorn@8.17.0";
import { drawnSite } from "../_shared/drawn-build.mjs";
import * as defaultCopy from "../_shared/business-default-copy.ts";
import { realAnswer, realLines } from "../_shared/blank-answers.mjs";
import { constantTimeEqual } from "../_shared/constant-time-equal.ts";
import { applyStaticOptionsToBase64, normalizeSiteOptions, resolveColourMode } from "../_shared/site-options.mjs";
import { applyDesignToBase64, designConfig, fontFilesFor, sceneFilesFor } from "../_shared/design-mixer.mjs";
import { PLAIN_PAGES, PLAIN_SHARED, plainPageBase64 } from "../_shared/plain-pages.mjs";
import { reviewsConfigExtra } from "../_shared/reviews.mjs";
import { creatorLinksConfigExtra } from "../_shared/creator-links.mjs";
import { applyPageCopyToBase64, pageCopyConfigExtra } from "../_shared/page-copy.mjs";
import { withServiceLinks } from "../_shared/service-pages.mjs";
import { EXTRA_PAGE_FILES, extraPages, withSavedWords } from "../_shared/extra-pages.mjs";
import { readExtraPageFacts } from "../_shared/extra-page-facts.mjs";
import { savePages } from "../_shared/github-pages.mjs";
import { applySectionsToBase64, sectionFilesFor } from "../_shared/site-sections.mjs";
import { finishPageBase64 } from "../_shared/page-text.mjs";
import { originFromNetlifySite, pagePath, robotsText, siteMap, sitePaths } from "../_shared/search-files.mjs";
import { buildGalleryConfig, bytesToBase64, galleryFileName, imageKindFromBytes, isMissingPhotoFunction, MAX_PUBLISH_BYTES, selectGalleryPhotos, sha256Hex, staleGalleryFiles } from "../_shared/site-photos.mjs";
import { MAX_BRAND_PUBLISH_BYTES, applyBrandConfig, brandFileName, buildBrandConfig, isMissingBrandFunction, selectBrandFiles, staleBrandFiles } from "../_shared/site-brand.mjs";
import { PARTS_FILE, RULES_FILE, addPartLinksToBase64, chooseParts, hasParts, isOurRules, partPaths, partsJson, rulesText } from "../_shared/site-parts.mjs";
import { withTwoStep } from "../_shared/two-step.ts";
import { oneSiteKey, PUBLIC_ONLY_KEY } from "../_shared/one-site-key.mjs";
import { removePhotoDetails } from "../_shared/photo-privacy.mjs";
import { publicKey, serverKey } from "../_shared/database-keys.ts";
import { buildLimitOver, waitForBuildLimit } from "../_shared/build-limit.ts";

type AutomationJob = {
  id: string;
  lock_token: string;
  client_id: string;
  project_id: string;
  job_type: string;
  payload?: Record<string, unknown> | null;
};

type JsonRecord = Record<string, unknown>;
type AdminClient = ReturnType<typeof createClient<DynamicDatabase>>;

const workerName = "build-business-website";
const headers = { "Content-Type": "application/json" };
// "_headers" is synced with the rest: the client repo is generated from an older template repository whose security headers did not allow the Cloudflare verification script, so a contact form with Turnstile never loaded (found 2026-12-06).
const blueprintFiles = ["_headers", "index.html", "app.js", "styles.css", "lead-form.js", "analytics.js", "assistant.js"];
const supportedThemeKeys = new Set(["midnight_blue", "charcoal_gold", "forest_emerald", "royal_violet", "navy_gold", "warm_earth", "fresh_green", "bold_red", "soft_pastel", "ocean_blue"]);

function requiredSecret(name: string) {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new Error(`Missing protected secret: ${name}`);
  return value;
}

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers });
}

type MutationGuardRpcClient = {
  rpc: (fn: never, args?: never) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

async function assertProviderMutationAllowed(admin: MutationGuardRpcClient, job: AutomationJob) {
  for (const [scopeType, scopeReference] of [["client", job.client_id], ["project", job.project_id]] as const) {
    const allowed = await admin.rpc("nxq_automation_scope_allowed" as never, {
      target_scope_type: scopeType,
      target_scope_reference: scopeReference,
    } as never);
    if (allowed.error) throw new Error(`Automation kill-switch check failed for ${scopeType}: ${allowed.error.message}`);
    if (allowed.data !== true) throw new Error(`Automation is paused by an Terium ${scopeType} or global kill switch.`);
  }
}

function normalizeJob(value: unknown): AutomationJob | null {
  if (value == null) return null;
  let normalized = value;
  if (typeof normalized === "string") normalized = JSON.parse(normalized);
  if (Array.isArray(normalized)) normalized = normalized[0] ?? null;
  if (!normalized || typeof normalized !== "object") throw new Error("Website build claim returned an invalid job shape.");
  const job = normalized as AutomationJob;
  if (!job.id || !job.client_id || !job.project_id || !job.job_type || !job.lock_token) throw new Error("Website build claim is missing required ids.");
  return job;
}

async function timedFetch(input: string, init: RequestInit = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

async function readJson(res: Response) {
  const text = await res.text();
  if (!text) return null;
  try { return JSON.parse(text); } catch { return { message: text }; }
}

const githubHeaders = (token: string) => ({
  Accept: "application/vnd.github+json",
  Authorization: `Bearer ${token}`,
  "X-GitHub-Api-Version": "2022-11-28",
  "Content-Type": "application/json",
});

const netlifyHeaders = (token: string) => ({
  Authorization: `Bearer ${token}`,
  "Content-Type": "application/json",
});

function concatBytes(...parts: Uint8Array[]) {
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function derLength(length: number) {
  if (length < 0x80) return Uint8Array.of(length);
  const bytes: number[] = [];
  let value = length;
  while (value > 0) {
    bytes.unshift(value & 0xff);
    value = Math.floor(value / 256);
  }
  return Uint8Array.of(0x80 | bytes.length, ...bytes);
}

function derWrap(tag: number, body: Uint8Array) {
  return concatBytes(Uint8Array.of(tag), derLength(body.length), body);
}

function pemBodyBytes(pem: string) {
  const body = pem
    .replace(/-----BEGIN [^-]+-----/g, '')
    .replace(/-----END [^-]+-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(body);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function bytesToPem(label: string, bytes: Uint8Array) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const encoded = btoa(binary);
  const lines = encoded.match(/.{1,64}/g)?.join('\n') || encoded;
  return `-----BEGIN ${label}-----\n${lines}\n-----END ${label}-----`;
}

function normalizeGithubPrivateKey(raw: string) {
  let pem = raw.trim();
  if ((pem.startsWith('"') && pem.endsWith('"')) || (pem.startsWith("'") && pem.endsWith("'"))) {
    pem = pem.slice(1, -1);
  }
  pem = pem.replace(/\\n/g, '\n').replace(/\r\n/g, '\n').trim();

  if (pem.includes('-----BEGIN PRIVATE KEY-----')) return pem;
  if (!pem.includes('-----BEGIN RSA PRIVATE KEY-----')) {
    throw new Error('GITHUB_APP_PRIVATE_KEY must be a PKCS#8 or PKCS#1 RSA PEM private key.');
  }

  const pkcs1 = pemBodyBytes(pem);
  const version = Uint8Array.of(0x02, 0x01, 0x00);
  const rsaAlgorithm = Uint8Array.of(
    0x30, 0x0d,
    0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01,
    0x05, 0x00,
  );
  const privateKeyOctet = derWrap(0x04, pkcs1);
  const pkcs8 = derWrap(0x30, concatBytes(version, rsaAlgorithm, privateKeyOctet));
  return bytesToPem('PRIVATE KEY', pkcs8);
}

async function githubInstallationToken(opens: string) {
  const appId = requiredSecret("GITHUB_APP_ID");
  const installationId = requiredSecret("GITHUB_APP_INSTALLATION_ID");
  const privateKey = await importPKCS8(normalizeGithubPrivateKey(requiredSecret("GITHUB_APP_PRIVATE_KEY")), "RS256");
  const now = Math.floor(Date.now() / 1000);
  const jwt = await new SignJWT({})
    .setProtectedHeader({ alg: "RS256" })
    .setIssuer(appId)
    .setIssuedAt(now - 30)
    .setExpirationTime(now + 540)
    .sign(privateKey);

  const res = await timedFetch(`https://api.github.com/app/installations/${installationId}/access_tokens`, {
    method: "POST",
    headers: githubHeaders(jwt),
    body: opens,
  });
  const body = await readJson(res);
  if (!res.ok || typeof body?.token !== "string") throw new Error(`GitHub installation token failed (${res.status}).`);
  return body.token as string;
}

async function getBranchSha(owner: string, repo: string, branch: string, token: string) {
  const res = await timedFetch(`https://api.github.com/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(branch)}`, {
    headers: githubHeaders(token),
  });
  if (!res.ok) return null;
  const body = await readJson(res);
  return typeof body?.object?.sha === "string" ? body.object.sha : null;
}

async function ensureSafeBranch(owner: string, repo: string, sourceBranch: string, token: string) {
  const existing = await getBranchSha(owner, repo, sourceBranch, token);
  if (existing) return existing;

  const mainSha = await getBranchSha(owner, repo, "main", token);
  if (!mainSha) throw new Error("Client repository main branch is not ready.");
  const res = await timedFetch(`https://api.github.com/repos/${owner}/${repo}/git/refs`, {
    method: "POST",
    headers: githubHeaders(token),
    body: JSON.stringify({ ref: `refs/heads/${sourceBranch}`, sha: mainSha }),
  });
  if (!res.ok) {
    const body = await readJson(res);
    throw new Error(`GitHub safe branch creation failed (${res.status}): ${String(body?.message || "Unknown error")}`);
  }
  return mainSha;
}

async function fetchBlueprintFile(path: string, token: string, template: string = TEMPLATES.v1) {
  if (template !== TEMPLATES.v1 && template !== TEMPLATES.v2) throw new Error("Unknown website template.");
  const owner = requiredSecret("NXQ_AUTOMATION_SOURCE_OWNER");
  const repo = requiredSecret("NXQ_AUTOMATION_SOURCE_REPO");
  const ref = Deno.env.get("NXQ_AUTOMATION_SOURCE_REF")?.trim() || "main";
  const url = `https://api.github.com/repos/${owner}/${repo}/contents/templates/${template}/${path}?ref=${encodeURIComponent(ref)}`;
  const res = await timedFetch(url, { headers: githubHeaders(token) });
  const body = await readJson(res);
  if (!res.ok || typeof body?.content !== "string") throw new Error(`Business blueprint ${path} could not be loaded.`);
  return body.content.replace(/\n/g, "");
}

// The file as the client's site has it today, or null when it is not there yet.
async function readRepoFile(owner: string, repo: string, branch: string, path: string, token: string): Promise<string | null> {
  const res = await timedFetch(`https://api.github.com/repos/${owner}/${repo}/contents/${path}?ref=${encodeURIComponent(branch)}`, { headers: githubHeaders(token) });
  if (res.status === 404) return null;
  const body = await readJson(res);
  if (!res.ok || typeof body?.content !== "string") throw new Error(`GitHub file lookup failed for ${path} (${res.status}).`);
  return body.content;
}

async function upsertRepoFile(owner: string, repo: string, branch: string, path: string, base64Content: string, token: string, message: string) {
  const lookup = await timedFetch(`https://api.github.com/repos/${owner}/${repo}/contents/${path}?ref=${encodeURIComponent(branch)}`, {
    headers: githubHeaders(token),
  });
  let sha: string | undefined;
  if (lookup.ok) {
    const existing = await readJson(lookup);
    if (typeof existing?.sha === "string") sha = existing.sha;
    const existingContent = typeof existing?.content === "string" ? existing.content.replace(/\s/g, "") : "";
    if (existingContent && existingContent === base64Content.replace(/\s/g, "")) {
      return { unchanged: true, content: { sha } };
    }
  } else if (lookup.status !== 404) {
    throw new Error(`GitHub file lookup failed for ${path} (${lookup.status}).`);
  }

  const res = await timedFetch(`https://api.github.com/repos/${owner}/${repo}/contents/${path}`, {
    method: "PUT",
    headers: githubHeaders(token),
    body: JSON.stringify({ message, content: base64Content, branch, ...(sha ? { sha } : {}) }),
  });
  const body = await readJson(res);
  if (!res.ok) throw new Error(`GitHub file write failed for ${path} (${res.status}): ${String(body?.message || "Unknown error")}`);
  return body;
}

async function listRepoDirectory(owner: string, repo: string, branch: string, path: string, token: string) {
  const res = await timedFetch(`https://api.github.com/repos/${owner}/${repo}/contents/${path}?ref=${encodeURIComponent(branch)}`, { headers: githubHeaders(token) });
  if (res.status === 404) return [] as { name: string; sha: string }[];
  if (!res.ok) throw new Error(`GitHub folder lookup failed for ${path} (${res.status}).`);
  const body = await readJson(res);
  return (Array.isArray(body) ? body : [])
    .filter((item: JsonRecord) => item && item.type === "file" && typeof item.name === "string" && typeof item.sha === "string")
    .map((item: JsonRecord) => ({ name: String(item.name), sha: String(item.sha) }));
}

async function deleteRepoFile(owner: string, repo: string, branch: string, path: string, sha: string, token: string, message: string) {
  const res = await timedFetch(`https://api.github.com/repos/${owner}/${repo}/contents/${path}`, {
    method: "DELETE",
    headers: githubHeaders(token),
    body: JSON.stringify({ message, sha, branch }),
  });
  if (!res.ok && res.status !== 404) throw new Error(`GitHub file delete failed for ${path} (${res.status}).`);
}

// GitHub's git data API, for saving many pages in one step (github-pages.mjs).
async function githubData(method: string, path: string, token: string, body?: unknown) {
  const res = await timedFetch(`https://api.github.com${path}`, { method, headers: githubHeaders(token), ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const answer = await readJson(res);
  if (!res.ok) throw new Error(`GitHub ${method} failed for the page update (${res.status}).`);
  return answer;
}

function encodeBase64(value: string) {
  return btoa(unescape(encodeURIComponent(value)));
}

function clean(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function clipText(value: string, max: number) {
  const normalized = value.replace(/\s+/g, " ").trim();
  if (normalized.length <= max) return normalized;
  const candidate = normalized.slice(0, max + 1);
  const boundary = candidate.lastIndexOf(" ");
  const clipped = boundary >= Math.floor(max * 0.7)
    ? candidate.slice(0, boundary)
    : normalized.slice(0, max);
  return clipped.replace(/[-,:;/]+$/g, "").trim();
}

function record(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : {};
}

function textList(value: unknown, max: number) {
  return Array.isArray(value) ? value.map((item) => clean(item)).filter(Boolean).slice(0, max) : [];
}

function serviceDescription(service: string, businessType: string) {
  return defaultCopy.defaultServiceDescription(service, businessType);
}

function buildSiteConfig(buildPlan: JsonRecord, runtime: JsonRecord = {}, extras: { gallery?: JsonRecord | null } = {}) {
  const business = record(buildPlan.business);
  const architecture = record(buildPlan.information_architecture);
  const enrichment = record(buildPlan.ai_enrichment);
  const enrichmentValidated = enrichment.status === "validated"
    && enrichment.deterministic_safety_merge === true
    && enrichment.schema_version === "nxq-business-build-plan-v1";
  const contentStrategy = enrichmentValidated ? record(buildPlan.content_strategy) : {};
  const designStrategy = enrichmentValidated ? record(buildPlan.design_strategy) : {};
  const hero = record(contentStrategy.hero);
  const strategySeo = record(contentStrategy.seo);
  const services = Array.isArray(buildPlan.services) ? buildPlan.services.map(String).filter(Boolean).slice(0, 8) : [];
  const serviceCopy = Array.isArray(contentStrategy.service_descriptions)
    ? contentStrategy.service_descriptions.map(record)
    : [];
  const serviceCopyLookup = new Map(serviceCopy.map((item) => [clean(item.service).toLowerCase(), clean(item.description)]));
  const businessName = clean(business.name) || "Our Business";
  const businessType = clean(business.type) || "service business";
  const serviceArea = realAnswer(business.service_area);
  const industryPreset = getBusinessIndustryPreset(businessType);
  const goals = realLines(buildPlan.goals);
  const desiredStyle = clean(buildPlan.desired_style);
  const primaryCta = clean(architecture.primary_cta) || "Contact us";
  const secondaryCta = clean(architecture.secondary_cta) || "View Services";
  const tierKey = clean(buildPlan.product_tier_key).toLowerCase() || "starter";
  const siteOptions = normalizeSiteOptions(buildPlan.site_options);
  const requestedThemeKey = clean(designStrategy.theme_key).toLowerCase();
  // The color theme the client tapped themselves wins over the plan's suggestion.
  const themeKey = siteOptions.theme_key || (supportedThemeKeys.has(requestedThemeKey) ? requestedThemeKey : "midnight_blue");
  const analyticsEndpoint = clean(runtime.analytics_endpoint);
  const analyticsIngestKey = clean(runtime.analytics_ingest_key);
  const analyticsProfileEnabled = runtime.analytics_profile_enabled === true;
  const leadEndpoint = clean(runtime.lead_endpoint);
  const leadFormKey = clean(runtime.lead_form_key);
  const challengeSiteKey = clean(runtime.challenge_site_key);
  // The "Ask a question" button is written only for a client who turned My assistant on, and only when the lead form (its front door) exists too.
  const assistantEndpoint = clean(runtime.assistant_endpoint);
  const assistantOn = runtime.assistant_enabled === true && Boolean(assistantEndpoint && leadEndpoint && leadFormKey);
  const advancedAnalytics = ["growth", "intelligence", "enterprise"].includes(tierKey);
  const mouseTracking = ["intelligence", "enterprise"].includes(tierKey);

  return {
    schemaVersion: "nxq-business-v1",
    business: {
      name: businessName,
      type: businessType,
      phone: realAnswer(business.contact_phone),
      email: realAnswer(business.contact_email),
      serviceArea,
    },
    brand: {
      eyebrow: clean(hero.eyebrow) || industryPreset?.heroEyebrow(serviceArea) || defaultCopy.defaultEyebrow(serviceArea),
      headline: clean(hero.headline) || industryPreset?.heroHeadline(businessName) || defaultCopy.defaultHeadline(businessName),
      subheadline: clean(hero.subheadline) || goals || industryPreset?.heroSubheadline || defaultCopy.defaultSubheadline(businessType),
      primaryCta: clean(architecture.primary_cta) || industryPreset?.primaryCta || primaryCta,
      secondaryCta: clean(architecture.secondary_cta) || industryPreset?.secondaryCta || secondaryCta,
      styleDirection: desiredStyle,
      positioning: clean(contentStrategy.positioning),
      valueProposition: clean(contentStrategy.value_proposition),
      voice: clean(contentStrategy.voice),
    },
    services: services.length ? services.map((service) => ({
      title: service,
      description: serviceCopyLookup.get(service.toLowerCase()) || getPresetServiceDescription(industryPreset, service) || serviceDescription(service, businessType),
    })) : [
      { title: defaultCopy.defaultFallbackServiceTitle, description: serviceDescription(defaultCopy.defaultFallbackServiceTitle, businessType) },
    ],
    trust: {
      heading: industryPreset?.trustHeading || defaultCopy.defaultTrustHeading,
      points: textList(contentStrategy.trust_points, 6).length >= 3
        ? textList(contentStrategy.trust_points, 6)
        : industryPreset?.trustPoints || defaultCopy.defaultTrustPoints(serviceArea),
    },
    about: {
      heading: defaultCopy.defaultAboutHeading(businessName),
      body: clean(contentStrategy.about_summary) || goals || industryPreset?.aboutBody(businessName, serviceArea) || defaultCopy.defaultAboutBody(businessName, businessType),
    },
    seo: {
      title: clean(strategySeo.title) || `${businessName} | ${businessType}`,
      description: clipText(clean(strategySeo.description) || `${businessName} provides ${businessType} services${serviceArea ? ` in ${serviceArea}` : ""}. Contact the team to get started.`, 160),
      keywords: textList(strategySeo.keywords, 10).length ? textList(strategySeo.keywords, 10) : (industryPreset?.seoKeywords || []),
      enabled: siteOptions.seo,
    },
    site: {
      smoothScroll: siteOptions.smooth_scroll,
    },
    design: {
      themeKey,
      colorMode: resolveColourMode(siteOptions.color_mode, themeKey),
      logoSpot: siteOptions.logo_spot,
      styleKey: siteOptions.site_style,
      scrollEffects: siteOptions.scroll_effects,
      ...designConfig(siteOptions.design),
      mood: clean(designStrategy.mood),
      paletteGuidance: textList(designStrategy.palette_guidance, 6),
      typographyGuidance: clean(designStrategy.typography_guidance),
      motionGuidance: clean(designStrategy.motion_guidance),
      selectedThroughDeterministicAllowlist: true,
    },
    strategy: {
      audiences: textList(contentStrategy.audiences, 5),
      aiEnrichmentValidated: enrichmentValidated,
      pageStrategy: Array.isArray(architecture.page_strategy) ? architecture.page_strategy.slice(0, 8) : [],
      industryPresetKey: industryPreset?.key || null,
    },
    ...(extras.gallery ? { gallery: extras.gallery } : {}),
    ...reviewsConfigExtra(buildPlan.reviews),
    ...creatorLinksConfigExtra(buildPlan.creator_links),
    ...pageCopyConfigExtra(buildPlan.page_copy),
    leads: {
      enabled: Boolean(leadEndpoint && leadFormKey),
      endpoint: leadEndpoint,
      formKey: leadFormKey,
      challengeRequired: Boolean(challengeSiteKey),
      challengeProvider: challengeSiteKey ? "cloudflare_turnstile" : "",
      challengeSiteKey,
    },
    ...(assistantOn ? { assistant: { enabled: true, endpoint: assistantEndpoint, formKey: leadFormKey, title: "Ask a question" } } : {}),
    analytics: {
      enabled: advancedAnalytics && analyticsProfileEnabled && Boolean(analyticsEndpoint && analyticsIngestKey),
      endpoint: analyticsEndpoint,
      ingestKey: analyticsIngestKey,
      consentRequired: true,
      consentVersion: "v1",
      clicks: true,
      scrollDepth: true,
      mouseTracking,
    },
  };
}

async function updateStep(admin: AdminClient, runId: string, stepKey: string, status: string, output: JsonRecord = {}) {
  const patch: JsonRecord = { status, output };
  if (status === "running") patch.started_at = new Date().toISOString();
  if (["completed", "failed", "blocked", "skipped"].includes(status)) patch.completed_at = new Date().toISOString();
  const res = await admin.from("website_automation_steps").update(patch).eq("run_id", runId).eq("step_key", stepKey);
  if (res.error) throw new Error(`Website step ${stepKey} update failed: ${res.error.message}`);
}

async function activatePreviewBuilds(siteId: string, branch: string) {
  if (!branch || branch === "main") throw new Error("Refusing to activate preview builds for main.");
  const token = requiredSecret("NETLIFY_ACCESS_TOKEN");
  const patchRes = await timedFetch(`https://api.netlify.com/api/v1/sites/${siteId}`, {
    method: "PATCH",
    headers: netlifyHeaders(token),
    body: JSON.stringify({
      build_settings: {
        allowed_branches: [branch],
        stop_builds: false,
      },
    }),
  });
  const patched = await readJson(patchRes);
  if (!patchRes.ok) throw new Error(`Netlify preview build activation failed (${patchRes.status}): ${String((patched as JsonRecord | null)?.message || "Unknown Netlify error")}`);
}

async function triggerBranchBuild(siteId: string, branch: string) {
  const token = requiredSecret("NETLIFY_ACCESS_TOKEN");
  const res = await timedFetch(`https://api.netlify.com/api/v1/sites/${siteId}/builds?branch=${encodeURIComponent(branch)}&clear_cache=true`, {
    method: "POST",
    headers: netlifyHeaders(token),
    body: "{}",
  });
  const body = await readJson(res);
  if (!res.ok) throw new Error(`Netlify preview build failed to start (${res.status}): ${String(body?.message || body?.error || "Unknown error")}`);
  return body;
}

// The website's own address, from Netlify's record of the site: the client's domain once it is attached, the free address before that. A hiccup fails the build so it retries;
// guessing would drop the main address from pages that already have one.
async function websiteOrigin(siteId: string) {
  const res = await timedFetch(`https://api.netlify.com/api/v1/sites/${encodeURIComponent(siteId)}`, { headers: netlifyHeaders(requiredSecret("NETLIFY_ACCESS_TOKEN")) });
  if (!res.ok) throw new Error(`Netlify website lookup failed (${res.status}).`);
  return originFromNetlifySite(await readJson(res));
}

async function reserveNetlifyBuild(admin: AdminClient, job: AutomationJob, runId: string, commitSha: string) {
  const reservation = await admin.rpc("nxq_reserve_netlify_build", {
    target_client_id: job.client_id,
    target_project_id: job.project_id,
    target_build_kind: "preview",
    target_reservation_key: `website-run:${runId}:netlify-preview:${commitSha}`,
    target_metadata: { website_automation_run_id: runId, expected_commit_sha: commitSha },
  });
  if (reservation.error) throw new Error(reservation.error.message);
  return reservation.data;
}

async function findExistingBranchDeploy(siteId: string, branch: string, expectedCommitSha: string) {
  const token = requiredSecret("NETLIFY_ACCESS_TOKEN");
  const res = await timedFetch(`https://api.netlify.com/api/v1/sites/${siteId}/deploys?per_page=20`, {
    headers: netlifyHeaders(token),
  });
  const body = await readJson(res);
  if (!res.ok || !Array.isArray(body)) throw new Error(`Netlify preview reconciliation lookup failed (${res.status}).`);
  const deploy = body.find((item: JsonRecord) =>
    item.branch === branch
    && item.commit_ref === expectedCommitSha
    && (item.context === "branch-deploy" || item.branch === branch)
  );
  if (!deploy) return null;
  if (deploy.state === "error") throw new Error(`Netlify branch preview failed: ${String(deploy.error_message || "Unknown build error")}`);
  return {
    id: String(deploy.id || ""),
    state: String(deploy.state || "unknown"),
    url: String(deploy.deploy_ssl_url || deploy.ssl_url || deploy.deploy_url || deploy.url || ""),
    commitSha: String(deploy.commit_ref || ""),
    reconciled_existing_deploy: true,
  };
}

async function findBranchDeployState(siteId: string, branch: string, expectedCommitSha: string) {
  const token = requiredSecret("NETLIFY_ACCESS_TOKEN");
  const res = await timedFetch(`https://api.netlify.com/api/v1/sites/${siteId}/deploys?per_page=20`, {
    headers: netlifyHeaders(token),
  });
  const body = await readJson(res);
  if (!res.ok || !Array.isArray(body)) throw new Error(`Netlify preview state lookup failed (${res.status}).`);
  const deploy = body.find((item: JsonRecord) =>
    item.branch === branch
    && item.commit_ref === expectedCommitSha
    && (item.context === "branch-deploy" || item.branch === branch)
  );
  if (!deploy) return null;
  return {
    id: String(deploy.id || ""),
    state: String(deploy.state || "unknown"),
    url: String(deploy.deploy_ssl_url || deploy.ssl_url || deploy.deploy_url || deploy.url || ""),
    commitSha: String(deploy.commit_ref || ""),
    createdAt: String(deploy.created_at || ""),
    updatedAt: String(deploy.updated_at || ""),
    errorMessage: String(deploy.error_message || ""),
  };
}

function providerBillingBlockReason(message: string) {
  return /credit usage exceeded|operational credits|production deploys .* paused|account.*credit/i.test(message)
    ? "EXTERNAL_PROVIDER_BILLING_BLOCKER: Netlify deployment capacity is paused by account credits. Terium preserved the existing repository, safe branch, generated files, and exact commit and will retry after the provider account resumes."
    : "";
}

function providerCapacityBlockReason(deploy: { state: string; createdAt: string; updatedAt: string } | null, waitStartedAt: string) {
  if (deploy && ["ready", "error"].includes(deploy.state)) return "";
  const started = Date.parse(deploy?.createdAt || deploy?.updatedAt || waitStartedAt);
  if (!Number.isFinite(started)) return "";
  const ageMs = Date.now() - started;
  if (ageMs < 20 * 60 * 1000) return "";
  return deploy
    ? `EXTERNAL_PROVIDER_CAPACITY_BLOCKER: Netlify preview deploy has remained ${deploy.state || "pending"} for more than 20 minutes. Terium will keep the exact commit queued and retry automatically when provider capacity resumes.`
    : "EXTERNAL_PROVIDER_CAPACITY_BLOCKER: Netlify has not created a preview deploy for the exact commit after 20 minutes. Provider builds may be paused by account credits or capacity. Terium preserved the repository, safe branch, generated files, and exact commit and will retry automatically.";
}

async function findReadyBranchDeploy(siteId: string, branch: string, expectedCommitSha: string) {
  const token = requiredSecret("NETLIFY_ACCESS_TOKEN");
  const res = await timedFetch(`https://api.netlify.com/api/v1/sites/${siteId}/deploys?per_page=20`, {
    headers: netlifyHeaders(token),
  });
  const body = await readJson(res);
  if (!res.ok || !Array.isArray(body)) throw new Error(`Netlify preview lookup failed (${res.status}).`);
  const deploy = body.find((item: JsonRecord) =>
    item.branch === branch
    && item.commit_ref === expectedCommitSha
    && (item.context === "branch-deploy" || item.branch === branch)
  );
  if (!deploy) return null;
  if (deploy.state === "error") throw new Error(`Netlify branch preview failed: ${String(deploy.error_message || "Unknown build error")}`);
  if (deploy.state !== "ready") return null;
  return {
    id: String(deploy.id || ""),
    url: String(deploy.deploy_ssl_url || deploy.ssl_url || deploy.deploy_url || deploy.url || ""),
    commitSha: String(deploy.commit_ref || ""),
  };
}

// "Our work" photos: the database hands over only photos whose malware scan came back clean AND released. Each file is downloaded with the service role,
// its real type is checked from its bytes, and it is committed under a name WE choose (gallery/work-01.jpg ...). Nothing here can fail the whole build:
// a missing function (migration not applied), an unreadable file or a wrong-type file just means that photo is not shown, and the step output says why.
async function publishGalleryPhotos(admin: AdminClient, job: AutomationJob, owner: string, repo: string, branch: string, token: string) {
  const none = { config: null as JsonRecord | null, published: 0, skipped: [] as JsonRecord[] };
  const photoRes = await admin.rpc("get_site_photos_for_build", { target_client_id: job.client_id });
  if (photoRes.error) {
    if (isMissingPhotoFunction(photoRes.error)) return none; // migration not applied yet: no photos, and no folder to clean
    // Never publish a site that silently lost its photos because of a hiccup: fail so the build retries.
    throw new Error("Website photos could not be read, so the build will retry.");
  }
  const { selected, skipped } = selectGalleryPhotos(photoRes.data);
  const published: { name: string; alt: string; caption: string }[] = [];
  const notes: JsonRecord[] = [...skipped];
  for (const row of selected) {
    await assertProviderMutationAllowed(admin, job); // a paused client or a kill switch always stops the build; it is never swallowed below
    // A photo that is permanently unusable (wrong type, too big, changed after its scan) is skipped and reported. A TEMPORARY problem (a storage or GitHub hiccup,
    // a rate limit, a timeout) must never silently drop a photo that is already live, so those errors are not caught: the build fails and retries, and the cleanup below never runs.
    const download = await admin.storage.from(String(row.bucket_id)).download(String(row.storage_path));
    if (download.error || !download.data) throw new Error("A website photo could not be downloaded, so the build will retry.");
    const bytes = new Uint8Array(await download.data.arrayBuffer());
    if (bytes.length > MAX_PUBLISH_BYTES) { notes.push({ file_id: row.file_id, reason: "larger than 4 MB" }); continue; }
    const kind = imageKindFromBytes(bytes);
    if (!kind || kind !== String(row.file_type).toLowerCase()) { notes.push({ file_id: row.file_id, reason: "the file is not the image type it claims" }); continue; }
    if (await sha256Hex(bytes) !== String(row.content_sha256).toLowerCase()) { notes.push({ file_id: row.file_id, reason: "the file changed after its safety check" }); continue; }
    // Taken out at upload already; done again here because files from before that rule, or any other way in, end up in a public folder too.
    const safe = removePhotoDetails(bytes);
    if (!safe) { notes.push({ file_id: row.file_id, reason: "its hidden details (such as the place it was taken) could not be removed" }); continue; }
    const name = galleryFileName(published.length, kind);
    await upsertRepoFile(owner, repo, branch, `gallery/${name}`, bytesToBase64(safe.bytes), token, `Terium Business v1: sync website photo ${name}`);
    published.push({ name, alt: String(row.alt_text || ""), caption: String(row.caption || "") });
  }
  // Remove gallery files this build did not write (removed, flagged or re-typed photos) so nothing stale stays public. A failure here fails the build on purpose.
  const existing = await listRepoDirectory(owner, repo, branch, "gallery", token);
  for (const stale of existing.filter((file) => staleGalleryFiles([file.name], published.map((item) => item.name)).length > 0)) {
    await assertProviderMutationAllowed(admin, job);
    await deleteRepoFile(owner, repo, branch, `gallery/${stale.name}`, stale.sha, token, `Terium Business v1: remove website photo ${stale.name}`);
  }
  return { config: buildGalleryConfig(published) as JsonRecord | null, published: published.length, skipped: notes };
}

// The client's LOGO and BACKGROUND (draft migration 15): same protections as the "Our work" photos. The database hands over only pictures whose malware scan came back clean AND released
// and that the owner has not hidden; each file is downloaded with the service role, its real type and fingerprint are checked, and it is committed under a name WE choose
// (brand/logo.png, brand/background.jpg). Nothing PERMANENT can fail the whole build (a wrong-type or changed file is skipped and reported); a TEMPORARY problem fails the build so it retries,
// and the cleanup below never runs after one, so a picture that is already live is never dropped by a hiccup.
async function publishBrandPictures(admin: AdminClient, job: AutomationJob, owner: string, repo: string, branch: string, token: string) {
  const none = { config: null as JsonRecord | null, published: 0, skipped: [] as JsonRecord[] };
  const brandRes = await admin.rpc("get_site_brand_for_build", { target_client_id: job.client_id });
  if (brandRes.error) {
    if (isMissingBrandFunction(brandRes.error)) return none; // migration not applied yet: no brand pictures, and no folder to clean
    throw new Error("Website brand pictures could not be read, so the build will retry.");
  }
  const { selected, skipped, settings } = selectBrandFiles(brandRes.data);
  const published: Record<string, string> = {};
  const notes: JsonRecord[] = [...skipped];
  for (const role of ["logo", "background"] as const) {
    const row = selected[role];
    if (!row) continue;
    await assertProviderMutationAllowed(admin, job); // a paused client or a kill switch always stops the build; it is never swallowed below
    const download = await admin.storage.from(String(row.bucket_id)).download(String(row.storage_path));
    if (download.error || !download.data) throw new Error("A website brand picture could not be downloaded, so the build will retry.");
    const bytes = new Uint8Array(await download.data.arrayBuffer());
    if (bytes.length > MAX_BRAND_PUBLISH_BYTES) { notes.push({ file_id: row.file_id, reason: "larger than 8 MB" }); continue; }
    const kind = imageKindFromBytes(bytes);
    if (!kind || kind !== String(row.file_type).toLowerCase()) { notes.push({ file_id: row.file_id, reason: "the file is not the image type it claims" }); continue; }
    if (await sha256Hex(bytes) !== String(row.content_sha256).toLowerCase()) { notes.push({ file_id: row.file_id, reason: "the file changed after its safety check" }); continue; }
    // Taken out at upload already; done again here because files from before that rule, or any other way in, end up in a public folder too.
    const safe = removePhotoDetails(bytes);
    if (!safe) { notes.push({ file_id: row.file_id, reason: "its hidden details (such as the place it was taken) could not be removed" }); continue; }
    const name = brandFileName(role, kind);
    await upsertRepoFile(owner, repo, branch, `brand/${name}`, bytesToBase64(safe.bytes), token, `Terium Business v1: sync website ${role} ${name}`);
    published[role] = name;
  }
  // Remove brand files this build did not write (removed, hidden, flagged or re-typed pictures) so nothing stale stays public. A failure here fails the build on purpose.
  const existing = await listRepoDirectory(owner, repo, branch, "brand", token);
  for (const stale of existing.filter((file) => staleBrandFiles([file.name], Object.values(published)).length > 0)) {
    await assertProviderMutationAllowed(admin, job);
    await deleteRepoFile(owner, repo, branch, `brand/${stale.name}`, stale.sha, token, `Terium Business v1: remove website picture ${stale.name}`);
  }
  return { config: buildBrandConfig({ published, settings }) as unknown as JsonRecord, published: Object.keys(published).length, skipped: notes };
}

// The store and booking page this client has open right now. "ours" is false when the site has forwarding rules somebody wrote by hand: those are never touched, and the site is built without the two pages.
async function readSiteParts(admin: AdminClient, job: AutomationJob, owner: string, repo: string, branch: string, token: string) {
  const app = Deno.env.get("NXQ_CHECKOUT_RETURN_BASE_URL")?.trim() || ""; // our own public address, the one store payments already return to
  const [products, storefront, booking, rules] = await Promise.all([
    admin.from("client_products").select("product_family_slug,status").eq("client_id", job.client_id),
    admin.from("commerce_storefronts").select("store_slug,status").eq("client_id", job.client_id).maybeSingle(),
    admin.from("booking_workspaces").select("public_slug,public_enabled,status").eq("client_id", job.client_id).eq("public_enabled", true).order("created_at").limit(1).maybeSingle(),
    readRepoFile(owner, repo, branch, RULES_FILE, token),
  ]);
  const failed = products.error || storefront.error || booking.error;
  if (failed) throw new Error(`Store and booking could not be read: ${failed.message}`);
  const ours = rules === null || isOurRules(new TextDecoder().decode(Uint8Array.from(atob(rules.replace(/\s/g, "")), (character) => character.charCodeAt(0))));
  const show = chooseParts({ products: products.data || [], storefront: storefront.data, booking: booking.data, app });
  return { ours, show: ours ? show : { ...show, shop: "", book: "" } };
}

async function readDrawnSite(admin: AdminClient, clientId: string) {
  const found = await admin.rpc("nxq_site_drawing_get", { target_client_id: clientId, which: "kept" });
  if (found.error) throw new Error(`The client's drawing could not be read: ${found.error.message}`);
  if (!found.data) throw new Error("The plan has a drawn home page, but the drawing is not there.");
  return drawnSite(record(found.data).files, { parse: parseScript });
}

async function processBuild(admin: AdminClient, job: AutomationJob) {
  const [clientRes, projectRes, configRes, approvalRes] = await Promise.all([
    admin.from("clients").select("id,status,business_name").eq("id", job.client_id).single(),
    admin.from("projects").select("id,build_plan,product_family_id").eq("id", job.project_id).eq("client_id", job.client_id).single(),
    admin.from("project_deployment_configs").select("github_owner,github_repo,netlify_site_id").eq("project_id", job.project_id).single(),
    admin.from("owner_approval_requests").select("id").eq("client_id", job.client_id).eq("request_type", "website_setup_review").eq("status", "accepted").limit(1).maybeSingle(),
  ]);
  if (!clientRes.data || !["approved", "active"].includes(String(clientRes.data.status))) throw new Error("Client is not approved for website generation.");
  if (!approvalRes.data) throw new Error("Accepted owner approval is required for website generation.");
  if (!projectRes.data?.build_plan || Object.keys(projectRes.data.build_plan).length === 0) throw new Error("Website build plan is not ready.");
  if (!configRes.data?.github_owner || !configRes.data?.github_repo || !configRes.data?.netlify_site_id) throw new Error("Project infrastructure is not ready yet.");

  let familySlug = "business";
  if (projectRes.data.product_family_id) {
    const family = await admin.from("product_families").select("slug").eq("id", projectRes.data.product_family_id).single();
    familySlug = String(family.data?.slug || "business");
  }
  if (familySlug !== "business") throw new Error(`Business website worker cannot build product family ${familySlug}.`);

  const runRes = await admin.from("website_automation_runs").select("id,source_branch,status").eq("project_id", job.project_id)
    .not("status", "in", '(published,failed,cancelled)').order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (!runRes.data?.id) throw new Error("Website automation run was not found.");
  const runId = runRes.data.id;
  const sourceBranch = String(runRes.data.source_branch);

  const analyticsEndpoint = Deno.env.get("NXQ_PUBLIC_ANALYTICS_ENDPOINT")?.trim() || "";
  const leadEndpoint = Deno.env.get("NXQ_PUBLIC_LEAD_ENDPOINT")?.trim() || "";
  const challengeSiteKey = Deno.env.get("NXQ_PUBLIC_TURNSTILE_SITE_KEY")?.trim() || "";
  const analyticsSetup = await admin.rpc("configure_website_analytics_for_project", { target_client_id: job.client_id, target_project_id: job.project_id });
  if (analyticsSetup.error) throw new Error(`Analytics profile setup failed: ${analyticsSetup.error.message}`);
  const analyticsProfile = await admin.from("website_analytics_profiles").select("public_ingest_key,status").eq("project_id", job.project_id).single();
  if (analyticsProfile.error) throw new Error(`Analytics profile load failed: ${analyticsProfile.error.message}`);
  if (analyticsEndpoint) {
    const analyticsFlag = await admin.from("website_analytics_profiles").update({ ingest_endpoint_configured: true, updated_at: new Date().toISOString() }).eq("project_id", job.project_id);
    if (analyticsFlag.error) throw new Error(`Analytics endpoint state failed: ${analyticsFlag.error.message}`);
  }
  const leadForm = await admin.rpc("create_default_business_lead_form", { target_client_id: job.client_id, target_project_id: job.project_id });
  if (leadForm.error) throw new Error(`Lead form setup failed: ${leadForm.error.message}`);
  if (challengeSiteKey && leadForm.data) {
    const challengeConfig = await admin.from("business_lead_forms").update({ require_challenge: true, challenge_provider: "cloudflare_turnstile", updated_at: new Date().toISOString() }).eq("form_key", String(leadForm.data));
    if (challengeConfig.error) throw new Error(`Lead challenge setup failed: ${challengeConfig.error.message}`);
  }
  // Not applied yet or unreadable means "off": a build never fails because of the assistant. The answer function sits beside the lead function, so its address is derived from it.
  const assistantSettings = await admin.from("client_assistant_settings").select("enabled").eq("client_id", job.client_id).maybeSingle();
  const assistantEndpoint = leadEndpoint.replace(/\/ingest-business-lead\/?$/, "/answer-site-question");
  const runtimeConfig: JsonRecord = {
    assistant_enabled: !assistantSettings.error && assistantSettings.data?.enabled === true,
    assistant_endpoint: assistantEndpoint !== leadEndpoint ? assistantEndpoint : "",
    analytics_endpoint: analyticsEndpoint,
    analytics_ingest_key: String(analyticsProfile.data?.public_ingest_key || ""),
    analytics_profile_enabled: analyticsProfile.data?.status === "enabled",
    lead_endpoint: leadEndpoint,
    lead_form_key: String(leadForm.data || ""),
    challenge_site_key: challengeSiteKey,
  };

  const token = await githubInstallationToken(oneSiteKey(configRes.data.github_repo, "write"));
  // The page templates live in our own repository, so they get a second key that can only read there.
  const templateToken = await githubInstallationToken(oneSiteKey(requiredSecret("NXQ_AUTOMATION_SOURCE_REPO"), "read")).catch(() => githubInstallationToken(PUBLIC_ONLY_KEY));
  await updateStep(admin, runId, "prepare_safe_branch", "running");
  await assertProviderMutationAllowed(admin, job);
  await ensureSafeBranch(configRes.data.github_owner, configRes.data.github_repo, sourceBranch, token);
  await updateStep(admin, runId, "prepare_safe_branch", "completed", { branch: sourceBranch });

  await updateStep(admin, runId, "generate_website_draft", "running");
  // Options a crawler or the first paint must see WITHOUT running scripts (a "no search listing" tag, a light-only page) are written into index.html itself.
  // Pages of their own for services, towns and locations, only from the client's own words and facts (extra-pages.mjs has the rules). A service card links to its page.
  const plainConfig = buildSiteConfig(projectRes.data.build_plan as JsonRecord, runtimeConfig);
  const pageOptions = { ...normalizeSiteOptions((projectRes.data.build_plan as JsonRecord).site_options), theme_key: plainConfig.design.themeKey };
  const listed = plainConfig.seo.enabled !== false;
  const origin = await websiteOrigin(configRes.data.netlify_site_id);
  const pageFacts = await readExtraPageFacts(admin, job.client_id);
  // The client's pictures go in before the pages, because every page names one of them for shared links (search-files.mjs).
  const gallery = await publishGalleryPhotos(admin, job, configRes.data.github_owner, configRes.data.github_repo, sourceBranch, token);
  const brand = await publishBrandPictures(admin, job, configRes.data.github_owner, configRes.data.github_repo, sourceBranch, token);
  const pictures = applyBrandConfig({ business: { name: plainConfig.business.name }, gallery: gallery.config }, brand.config);
  const extra = extraPages({
    plan: withSavedWords(projectRes.data.build_plan, pageFacts.saved), config: plainConfig, locations: pageFacts.locations, locationServices: pageFacts.locationServices,
    look: { options: pageOptions, multiPage: templateFor(projectRes.data.build_plan as JsonRecord) === TEMPLATES.v2 }, origin, listed, pictures,
  });
  const servicePages = extra.services;
  const siteConfig = withServiceLinks(plainConfig, servicePages);
  // The real title, description, share tags, structured data and headline are also written into the saved page itself, so link previews and crawlers that do not run scripts see them (audit F3).
  const staticFacts = staticSeoFacts(siteConfig);
  let staticSeoReport: JsonRecord = {};
  // Multi-page (parked template v2, docs/MULTI_PAGE_TEMPLATE_PLAN.md): only a plan that says exactly "business-v2" uses it; every existing client stays on v1.
  // The pages a client gets come from the planner's page names and the plan's tier; only those pages are copied, and the links to the others are removed from the saved HTML.
  const buildPlanRecord = projectRes.data.build_plan as JsonRecord;
  const template: string = templateFor(buildPlanRecord);
  const multiPage = template === TEMPLATES.v2;
  const pageIds: string[] = multiPage ? choosePages(record(buildPlanRecord.information_architecture).pages, String(buildPlanRecord.product_tier_key ?? "")) : [];
  const plannedFiles: string[] = multiPage ? [...filesFor(pageIds).pages, ...filesFor(pageIds).shared, ...fontFilesFor(pageOptions.design), ...sceneFilesFor(pageOptions.design), ...sectionFilesFor(buildPlanRecord.custom_sections)] : blueprintFiles;
  const pageReports: JsonRecord = {};
  // A home page the AI drew for this client alone (design-client-site). It takes the place of the template's home page; every other page stays ours and takes its colors and lettering.
  // It is read and checked again here. A plan that promises one and does not have it stops the build: the client must never get a different page than the one they said yes to.
  const drawn = buildPlanRecord.drawn_site ? await readDrawnSite(admin, String(job.client_id)) : null;
  if (drawn && !multiPage) throw new Error("A drawn home page needs the website template with several pages.");
  // Search engines and AI assistants: every page carries its own words in the saved file, and the site has a site map and robots.txt (search-files.mjs has the rules).
  const wordsReport: JsonRecord = {};
  // The client's store and booking page on this same address (site-parts.mjs has the rules). Nothing to show, or no address of ours known: the website is built exactly as before.
  const parts = await readSiteParts(admin, job, configRes.data.github_owner, configRes.data.github_repo, sourceBranch, token);
  const partLinks: JsonRecord = {};
  const finishPage = (base64: string, pageId: string) => {
    const page = finishPageBase64(base64, siteConfig, { origin, path: pagePath(pageId), listed, pictures, links: ["home", "services"].includes(pageId) ? extra.links : undefined });
    wordsReport[pageId] = { applied: page.applied.length, skipped: page.skipped };
    const menu = addPartLinksToBase64(page.base64, parts.show, { onePage: !multiPage });
    if (hasParts(parts.show)) partLinks[pageId] = { added: menu.added, skipped: menu.skipped };
    return menu.base64;
  };
  for (const file of plannedFiles) {
    if (drawn && file === "index.html") continue; // written further down, when the logo and the photos are known
    const fetched = await fetchBlueprintFile(file, templateToken, template);
    let content = fetched;
    if (drawn && file === "styles.css") content = encodeBase64(new TextDecoder().decode(Uint8Array.from(atob(fetched.replace(/\s/g, "")), (c) => c.charCodeAt(0))) + drawn.pagesStyle);
    const pageId: string | null = multiPage ? pageIdForFile(file) : null;
    if (pageId) {
      // Every page gets the static options (such as "hide from search" and light mode) and its own title, description and share tags; the home page's report keeps the shape the proof step already reads.
      const page = applyPageToBase64(applyDesignToBase64(applyStaticOptionsToBase64(fetched, pageOptions), pageOptions, pageId), staticFacts, pageId, pageIds);
      // Per-site heading wording goes into the saved page too (no flash of the default words); a missing anchor is skipped and reported, never a failed build.
      const wording = applyPageCopyToBase64(page.base64, pageId, buildPlanRecord.page_copy);
      // Sections made for this business (only when the plan has them) go in after the page's own order is set; then the finished page gets its words.
      content = finishPage(applySectionsToBase64(wording.base64, pageId, buildPlanRecord.custom_sections), pageId);
      pageReports[pageId] = { applied: page.seo.applied, skipped: page.seo.skipped, links_removed: page.links.removed, links_skipped: page.links.skipped, copy_applied: wording.applied, copy_skipped: wording.skipped };
      if (pageId === "home") staticSeoReport = { applied: page.seo.applied, skipped: page.seo.skipped };
    } else if (file === "index.html") {
      const page = applyStaticSeoToBase64(applyStaticOptionsToBase64(fetched, pageOptions), staticFacts);
      content = finishPage(page.base64, "home");
      staticSeoReport = { applied: page.seo.applied, skipped: page.seo.skipped }; // a part whose placeholder is missing is skipped and reported, never a failed build
    }
    await assertProviderMutationAllowed(admin, job);
    await upsertRepoFile(configRes.data.github_owner, configRes.data.github_repo, sourceBranch, file, content, token, `Terium Business ${multiPage ? "v2" : "v1"}: sync ${file}`);
  }
  // Privacy, terms, accessibility and "page not found" in the client's own look. Wording the client changed is kept, and a page we cannot read safely is left exactly as it is.
  const legalPages: Record<string, string> = {};
  for (const file of [...PLAIN_SHARED, ...PLAIN_PAGES]) {
    let content: string = await fetchBlueprintFile(file, templateToken, template);
    if (PLAIN_PAGES.includes(file)) {
      const existing = await readRepoFile(configRes.data.github_owner, configRes.data.github_repo, sourceBranch, file, token);
      const page = plainPageBase64(content, existing, { businessName: siteConfig.business.name, options: pageOptions, multiPage });
      legalPages[file] = !page ? "left_alone" : page.kept ? "own_words_kept" : "standard_words";
      if (!page) continue;
      content = page.base64;
    }
    await assertProviderMutationAllowed(admin, job);
    await upsertRepoFile(configRes.data.github_owner, configRes.data.github_repo, sourceBranch, file, content, token, `Terium Business ${multiPage ? "v2" : "v1"}: sync ${file}`);
  }
  // All of these pages in one step. A page whose service, town or location is gone, or is no longer part of the plan, is removed in the same step.
  const extraSaved = await savePages({
    repository: `${configRes.data.github_owner}/${configRes.data.github_repo}`, branch: sourceBranch, files: extra.files, owned: EXTRA_PAGE_FILES, message: "Terium: service, town and location pages",
    before: () => assertProviderMutationAllowed(admin, job), call: (method: string, path: string, body?: unknown) => githubData(method, path, token, body),
  });
  const paths = sitePaths(multiPage ? pageIds : ["home"], [...partPaths(parts.show), ...extra.paths]);
  const map = listed ? siteMap(origin, paths) : null;
  await assertProviderMutationAllowed(admin, job);
  await upsertRepoFile(configRes.data.github_owner, configRes.data.github_repo, sourceBranch, "robots.txt", encodeBase64(robotsText(map ? origin : "")), token, "Terium: refresh robots.txt");
  if (map) await upsertRepoFile(configRes.data.github_owner, configRes.data.github_repo, sourceBranch, "sitemap.xml", encodeBase64(map), token, "Terium: refresh site map");
  else {
    const old = (await listRepoDirectory(configRes.data.github_owner, configRes.data.github_repo, sourceBranch, "", token)).find((file) => file.name === "sitemap.xml");
    if (old) await deleteRepoFile(configRes.data.github_owner, configRes.data.github_repo, sourceBranch, "sitemap.xml", old.sha, token, "Terium: remove site map");
  }

  const withPages = <T extends JsonRecord>(config: T): T => (multiPage ? { ...config, schemaVersion: "nxq-business-v2", pages: pagesConfig(pageIds) } as T : config);
  if (parts.ours) {
    const rootFiles = hasParts(parts.show) ? [] : await listRepoDirectory(configRes.data.github_owner, configRes.data.github_repo, sourceBranch, "", token);
    const contents: [string, string][] = [
      [PARTS_FILE, partsJson(parts.show, { name: siteConfig.business.name, brandLogo: brand.config?.logo ?? null, pageIds: multiPage ? pageIds : null, options: pageOptions, listed })],
      [RULES_FILE, rulesText(parts.show, { listed })],
    ];
    for (const [file, content] of contents) {
      const old = rootFiles.find((item) => item.name === file);
      if (!content && !old) continue;
      await assertProviderMutationAllowed(admin, job);
      if (content) await upsertRepoFile(configRes.data.github_owner, configRes.data.github_repo, sourceBranch, file, encodeBase64(content), token, "Terium: shop and booking on this address");
      else if (old) await deleteRepoFile(configRes.data.github_owner, configRes.data.github_repo, sourceBranch, file, old.sha, token, "Terium: shop and booking are off");
    }
  }
  const generated = withServiceLinks(withPages(applyBrandConfig(buildSiteConfig(projectRes.data.build_plan as JsonRecord, runtimeConfig, { gallery: gallery.config }), brand.config)), servicePages);
  if (drawn) {
    const saved = drawn.home(generated, { pageIds, parts: parts.show, talksTo: [leadEndpoint, analyticsEndpoint, assistantEndpoint] });
    const page = applyPageToBase64(applyStaticOptionsToBase64(encodeBase64(saved), pageOptions), { ...staticFacts, title: drawn.look.title, description: drawn.look.description }, "home", pageIds);
    staticSeoReport = { applied: page.seo.applied, skipped: page.seo.skipped };
    for (const file of [...drawn.files.map((f) => ({ path: f.path, content: "base64" in f ? f.base64 : encodeBase64(f.text) })), { path: "index.html", content: finishPage(page.base64, "home") }]) {
      await assertProviderMutationAllowed(admin, job);
      await upsertRepoFile(configRes.data.github_owner, configRes.data.github_repo, sourceBranch, file.path, file.content, token, `Terium: the client's own home page, ${file.path}`);
    }
  }
  const generatedConfig = `export const siteConfig = ${JSON.stringify(withServiceLinks(withPages(applyBrandConfig(buildSiteConfig(projectRes.data.build_plan as JsonRecord, runtimeConfig, { gallery: gallery.config }), brand.config)), servicePages), null, 2)};\n`;
  await assertProviderMutationAllowed(admin, job);
  await upsertRepoFile(configRes.data.github_owner, configRes.data.github_repo, sourceBranch, "site.config.js", encodeBase64(generatedConfig), token, "Terium: generate client website config");
  const expectedPreviewCommitSha = await getBranchSha(configRes.data.github_owner, configRes.data.github_repo, sourceBranch, token);
  if (!expectedPreviewCommitSha) throw new Error("Generated preview branch commit could not be resolved.");
  await updateStep(admin, runId, "generate_website_draft", "completed", { blueprint: template, legal_pages: legalPages, page_words: wordsReport, site_parts: { shop: Boolean(parts.show.shop), book: Boolean(parts.show.book), own_rules_kept: !parts.ours, links: partLinks }, search_files: { address: origin, listed, site_map_pages: map ? paths.length : 0 }, location_pages: extra.locations.length, extra_pages_removed: extraSaved.removed, ...(multiPage ? { pages: pageIds, page_reports: pageReports, service_pages: servicePages.map((page: { slug: string }) => page.slug), town_pages: extra.towns.map((page: { slug: string }) => page.slug) } : {}), expected_preview_commit_sha: expectedPreviewCommitSha, gallery_photos: gallery.published, gallery_skipped: gallery.skipped, brand_pictures: brand.published, brand_skipped: brand.skipped });

  await updateStep(admin, runId, "run_quality_checks", "running");
  const quality = {
    business_name: Boolean(generated.business.name),
    services: generated.services.length > 0,
    contact_path: Boolean(generated.business.phone || generated.business.email),
    seo_title: Boolean(generated.seo.title),
    safe_branch: sourceBranch !== "main",
    production_auto_publish: false,
  };
  if (!quality.business_name || !quality.services || !quality.contact_path || !quality.seo_title || !quality.safe_branch) {
    throw new Error(`Website quality gate failed: ${JSON.stringify(quality)}`);
  }
  await updateStep(admin, runId, "run_quality_checks", "completed", { ...quality, expected_preview_commit_sha: expectedPreviewCommitSha, static_seo: staticSeoReport });

  await updateStep(admin, runId, "prepare_preview_request", "running");
  const previewRequestedAt = new Date().toISOString();
  await assertProviderMutationAllowed(admin, job);
  await activatePreviewBuilds(configRes.data.netlify_site_id, sourceBranch);
  let build = await findExistingBranchDeploy(configRes.data.netlify_site_id, sourceBranch, expectedPreviewCommitSha);
  if (!build) {
    await assertProviderMutationAllowed(admin, job);
    await reserveNetlifyBuild(admin, job, runId, expectedPreviewCommitSha);
    const started = await triggerBranchBuild(configRes.data.netlify_site_id, sourceBranch);
    build = started && !Array.isArray(started) ? { ...started, reconciled_existing_deploy: false } : { reconciled_existing_deploy: false };
  }
  await updateStep(admin, runId, "prepare_preview_request", "completed", { branch: sourceBranch, netlify_build_id: build?.id || null, expected_preview_commit_sha: expectedPreviewCommitSha, preview_requested_at: previewRequestedAt });
  await admin.from("website_automation_runs").update({ status: "testing", current_step: "preview_building" }).eq("id", runId);

  const queued = await admin.rpc("enqueue_automation_job", {
    target_client_id: job.client_id,
    target_project_id: job.project_id,
    target_job_type: "website_check_preview",
    target_idempotency_key: `website-run:${runId}:check-preview:v1`,
    target_payload: { execution_target: "edge", website_automation_run_id: runId, source_branch: sourceBranch, netlify_site_id: configRes.data.netlify_site_id, expected_preview_commit_sha: expectedPreviewCommitSha, preview_requested_at: previewRequestedAt },
    target_run_after: new Date(Date.now() + 30_000).toISOString(),
    target_priority: 45,
  });
  if (queued.error) throw new Error(`Preview check queue failed: ${queued.error.message}`);

  return { run_id: runId, source_branch: sourceBranch, blueprint: template, preview_check_job_id: queued.data };
}

async function processPreviewCheck(admin: AdminClient, job: AutomationJob) {
  const payload = job.payload || {};
  const runId = String(payload.website_automation_run_id || "");
  const branch = String(payload.source_branch || "");
  const siteId = String(payload.netlify_site_id || "");
  const expectedPreviewCommitSha = String(payload.expected_preview_commit_sha || "");
  if (!runId || !branch || !siteId || !expectedPreviewCommitSha) throw new Error("Preview check job is missing run, branch, site id, or expected commit.");

  let previewRequestedAt = String(payload.preview_requested_at || "");
  if (!previewRequestedAt) {
    const previewStep = await admin.from("website_automation_steps")
      .select("completed_at,started_at,created_at")
      .eq("run_id", runId)
      .eq("step_key", "prepare_preview_request")
      .maybeSingle();
    previewRequestedAt = String(previewStep.data?.completed_at || previewStep.data?.started_at || previewStep.data?.created_at || "");
  }

  const deployState = await findBranchDeployState(siteId, branch, expectedPreviewCommitSha);
  if (deployState?.state === "error") {
    throw new Error(`Netlify branch preview failed: ${deployState.errorMessage || "Unknown build error"}`);
  }
  if (!deployState || deployState.state !== "ready") {
    const capacityReason = providerCapacityBlockReason(deployState, previewRequestedAt);
    const deferred = await admin.rpc("defer_external_automation_job_v2", {
      target_job_id: job.id,
      target_lock_token: job.lock_token,
      worker_name: workerName,
      target_reason: capacityReason || "Netlify preview is still building.",
      retry_after: capacityReason ? "5 minutes" : "30 seconds",
    });
    if (deferred.error) throw new Error(`Preview wait deferral failed: ${deferred.error.message}`);
    return { run_id: runId, status: "preview_building", deferred: true, provider_blocked: Boolean(capacityReason) };
  }

  const deploy = await findReadyBranchDeploy(siteId, branch, expectedPreviewCommitSha);
  if (!deploy) {
    const deferred = await admin.rpc("defer_external_automation_job_v2", {
      target_job_id: job.id,
      target_lock_token: job.lock_token,
      worker_name: workerName,
      target_reason: "Netlify preview readiness changed during verification; retrying exact commit.",
      retry_after: "30 seconds",
    });
    if (deferred.error) throw new Error(`Preview verification deferral failed: ${deferred.error.message}`);
    return { run_id: runId, status: "preview_building", deferred: true };
  }

  await admin.from("website_automation_runs").update({
    status: "preview_ready",
    current_step: "client_review",
  }).eq("id", runId).eq("client_id", job.client_id).eq("project_id", job.project_id);
  if (deploy.commitSha !== expectedPreviewCommitSha) throw new Error("Netlify preview commit does not match the generated source commit.");
  await updateStep(admin, runId, "client_review", "completed", {
    automatic_preview_validation: true,
    preview_url: deploy.url,
    netlify_deploy_id: deploy.id,
    verified_preview_commit_sha: expectedPreviewCommitSha,
  });

  await admin.from("notification_deliveries").insert({
    client_id: job.client_id,
    project_id: job.project_id,
    channel: "in_app",
    recipient_kind: "client",
    template_key: "business_preview_ready",
    subject: "Your website preview is ready",
    body: `Your website preview is ready for review at ${deploy.url}.`,
    priority: "high",
    metadata: { preview_url: deploy.url, commit_sha: expectedPreviewCommitSha, run_id: runId },
  });

  return { run_id: runId, preview_url: deploy.url, netlify_deploy_id: deploy.id, verified_preview_commit_sha: expectedPreviewCommitSha, status: "preview_ready" };
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return response({ error: "POST required." }, 405);

  const supabaseUrl = requiredSecret("SUPABASE_URL");
  const anonKey = publicKey();
  const serviceRole = serverKey();
  const internalToken = Deno.env.get("NXQ_AUTOMATION_WORKER_TOKEN")?.trim() || "";
  const suppliedInternalToken = request.headers.get("x-nxq-worker-token")?.trim() || "";
  const authorization = request.headers.get("Authorization") || "";
  const admin = createClient(supabaseUrl, serviceRole, { auth: { persistSession: false } });

  let authorized = Boolean(internalToken && suppliedInternalToken && await constantTimeEqual(suppliedInternalToken, internalToken));
  if (!authorized && authorization) {
    const caller = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authorization } } });
    const user = await withTwoStep(request, caller.auth.getUser());
    if (user.data.user) {
      const owner = await admin.from("owner_users").select("id").eq("auth_user_id", user.data.user.id).maybeSingle();
      authorized = Boolean(owner.data?.id);
    }
  }
  if (!authorized) return response({ error: "Trusted automation or owner access required." }, 403);

  const claim = await admin.rpc("claim_next_external_automation_job_v2", {
    target_execution_target: "edge",
    worker_name: workerName,
    target_job_types: ["website_prepare_safe_branch", "website_check_preview"],
  });
  if (claim.error) return response({ error: claim.error.message }, 500);

  let job: AutomationJob | null;
  try { job = normalizeJob(claim.data); }
  catch (error) { return response({ error: error instanceof Error ? error.message : "Invalid website build claim." }, 500); }
  if (!job) return response({ ok: true, message: "No Business website jobs are ready." });

  try {
    const result = job.job_type === "website_prepare_safe_branch"
      ? await processBuild(admin, job)
      : await processPreviewCheck(admin, job);

    if ("deferred" in result && result.deferred === true) {
      return response({ ok: true, job_id: job.id, ...result });
    }

    const completed = await admin.rpc("complete_external_automation_job_v2", {
      target_job_id: job.id,
      target_lock_token: job.lock_token,
      worker_name: workerName,
      target_result: result,
    });
    if (completed.error) throw new Error(completed.error.message);
    await buildLimitOver(admin, job);
    return response({ ok: true, job_id: job.id, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown Business website build failure.";
    if (await waitForBuildLimit(admin, job, workerName, message)) return response({ ok: true, job_id: job.id, deferred: true, blocker: "monthly_build_limit" });
    const billingBlocker = providerBillingBlockReason(message);
    if (billingBlocker) {
      const deferred = await admin.rpc("defer_external_automation_job_v2", {
        target_job_id: job.id,
        target_lock_token: job.lock_token,
        worker_name: workerName,
        target_reason: billingBlocker,
        retry_after: "24 hours",
      });
      if (!deferred.error) {
        return response({ ok: true, job_id: job.id, deferred: true, provider_blocked: true, blocker: billingBlocker });
      }
      console.error("Failed to defer Netlify billing blocker", deferred.error.message);
    }
    const failed = await admin.rpc("fail_external_automation_job_v2", {
      target_job_id: job.id,
      target_lock_token: job.lock_token,
      worker_name: workerName,
      target_error: message,
    });
    if (failed.error) console.error("Failed to persist website build failure", failed.error.message);
    return response({ error: message, job_id: job.id }, 500);
  }
});
