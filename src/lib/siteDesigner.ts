// "Design my website": a paying client describes the site they want, answers up to three short questions, picks one of three designs made for them and asks for changes.
// This file talks to the design-client-site function and turns a design into a preview. The rules (limits, money, checks) are on the server; nothing here can go around them.
import { LIMITS, planSections, siteOptionsFrom } from "../../supabase/functions/_shared/design-parts.mjs";
import { finishDesign } from "../../supabase/functions/_shared/design-mixer.mjs";
import { normalizePageCopy } from "../../supabase/functions/_shared/page-copy.mjs";
import type { SiteSection } from "../../supabase/functions/_shared/site-sections.mjs";
import type { PreviewConfig, PreviewPageId } from "./sitePreview";
import type { PlacedLogoSpot } from "./websiteBrief";

export const designerLimits = LIMITS;

export type ClientDesign = {
  name: string; idea: string; look: Record<string, unknown>; sections: SiteSection[];
  copy: { eyebrow: string; headline: string; subheadline: string; about: string; button: string; closing_heading: string; closing_text: string; strengths: string[]; services: { name: string; text: string }[] } & Record<string, unknown>;
};
export type DesignerStep = "describe" | "questions" | "designing" | "pick" | "picked" | "done";
export type DesignerView = {
  step: DesignerStep; business: { name: string; type: string; area: string; pages: PreviewPageId[] }; words: string; likes: string; questions: { question: string; hint: string }[]; answers: string[];
  designs: ClientDesign[]; picked: number; offer: { said: string; design: ClientDesign } | null; roundsLeft: number; making: number;
};
// again: the server wants the same request once more (a design was sent back). reason: why it stopped. view: null when the server could not say where things stand.
export type DesignerAnswer = { ok: boolean; reason: string; again: boolean; view: DesignerView | null };
export type DesignerAsk = { action: "state" | "design" | "finish" } | { action: "describe"; words: string; likes: string } | { action: "answer"; answers: string[] } | { action: "pick"; index: number } | { action: "change"; wish: string } | { action: "keep"; which: "new" | "old" };
export type SiteDesigner = (ask: DesignerAsk) => Promise<DesignerAnswer>;

const ALL_PAGES: PreviewPageId[] = ["home", "services", "about", "contact"];
const STEPS: DesignerStep[] = ["describe", "questions", "designing", "pick", "picked", "done"];
const text = (value: unknown) => (typeof value === "string" ? value : "");
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const record = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? value : {}) as Record<string, unknown>;
const isDesign = (value: unknown): value is ClientDesign => { const d = record(value); return Boolean(record(d.look).recipe) && Array.isArray(record(d.copy).services) && Array.isArray(record(d.copy).strengths) && Array.isArray(d.sections); };

export function readDesignerAnswer(raw: unknown): DesignerAnswer {
  const r = record(raw); const business = record(r.business);
  const answer = { ok: r.ok === true, reason: text(r.reason) || (r.ok === true ? "" : "unavailable"), again: r.again === true };
  if (!STEPS.includes(r.step as DesignerStep)) return { ...answer, view: null };
  // A design whose services changed since it was made comes back empty; its place in the row has to stay, because a pick is a number.
  const designs = list(r.designs); const offer = record(r.offer);
  return { ...answer, view: {
    step: r.step as DesignerStep, business: { name: text(business.name), type: text(business.type), area: text(business.area), pages: ALL_PAGES.filter((id) => !Array.isArray(business.pages) || business.pages.includes(id)) }, words: text(r.words), likes: text(r.likes),
    questions: list(r.questions).map((q) => ({ question: text(record(q).question), hint: text(record(q).hint) })), answers: list(r.answers).map(text),
    designs: designs.map((d) => (isDesign(d) ? d : null)) as ClientDesign[], picked: Number.isInteger(r.picked) ? r.picked as number : -1, offer: isDesign(offer.design) ? { said: text(offer.said), design: offer.design } : null,
    roundsLeft: Number.isInteger(r.rounds_left) ? r.rounds_left as number : 0, making: Number.isInteger(r.making) ? r.making as number : 0,
  } };
}

type Functions = { invoke(name: string, options: { body: Record<string, unknown> }): PromiseLike<{ data: unknown; error: unknown }> };
export function createSiteDesigner(functions: Functions): SiteDesigner {
  return async (ask) => {
    try {
      const { data, error } = await functions.invoke("design-client-site", { body: ask });
      if (!error) return readDesignerAnswer(data);
      // A turned down request still says why, in the answer that came with the error.
      const context = (error as { context?: { json?: () => Promise<unknown> } }).context;
      return readDesignerAnswer(await context?.json?.().catch(() => null));
    } catch { return readDesignerAnswer(null); }
  };
}

const wait = (ms: number) => new Promise<void>((done) => { setTimeout(done, ms); });
// Asks for the designs one by one until the server says there are enough. It can never go round for ever: one design is asked for LIMITS.tries times at most, and the server has a hard stop of its own.
export async function makeDesigns(ask: SiteDesigner, onAnswer: (answer: DesignerAnswer) => void, wanted: () => boolean, pause = wait): Promise<void> {
  const most = LIMITS.designs * LIMITS.tries + 1;
  for (let turn = 0, looks = 0; turn < most && wanted(); turn += 1) {
    let answer = await ask({ action: "design" });
    // Another open tab, or this page before it was reloaded, is still waiting for the AI: look again now and then instead of asking twice.
    while (answer.reason === "busy" && looks < 12 && wanted()) { looks += 1; await pause(15_000); if (wanted()) answer = await ask({ action: "state" }); }
    if (!wanted()) return;
    onAnswer(answer);
    if (!answer.ok || answer.view?.step !== "designing") return;
  }
}
// A change is asked for once more when the first try was sent back.
export async function askForChange(ask: SiteDesigner, wish: string): Promise<DesignerAnswer> {
  const first = await ask({ action: "change", wish });
  return first.ok && first.again ? ask({ action: "change", wish }) : first;
}

// Why something stopped, in plain words. The first list opens the "not part of your plan" window; the second is only a sentence.
export const PAID_REASONS = ["allowance_used", "feature_share_used", "rounds_used", "calls_used"] as const;
export type PaidReason = (typeof PAID_REASONS)[number];
export const isPaidReason = (reason: string): reason is PaidReason => (PAID_REASONS as readonly string[]).includes(reason);
const WORDS: Record<string, string> = {
  too_short: "Tell us a little more, so there is something to design from. A few sentences are enough.",
  not_paid: "Your design starts as soon as your first payment is in.",
  no_plan: "Pick your plan first. Then your design can start.",
  setup_first: "Fill in your business name, what you do and your services first. Your design is made from those.",
  busy: "This is still being worked on, maybe in another tab. Give it a minute.",
  taken: "Someone else's website came too close to this one in the meantime, and no two sites from us may look alike. Please pick another design.",
  change_failed: "That change did not come out well enough to show you. It did not count. Try saying it another way.",
  no_design: "None of the designs were good enough to show you, so we stopped. Try again, or ask your team to take over.",
  not_possible: "That is not possible right now. Reload the page to see where things stand.",
  already_started: "Your designs are already being made from what you wrote before. You can ask for changes after you pick one.",
  finished: "Your design is already on its way to your team.",
  sign_in: "You were signed out. Please sign in again.",
  client_not_allowed: "Your account cannot use this right now. Your team can tell you why.",
  off: "This is not switched on yet.", switched_off: "This is taking a break right now. Nothing you wrote is lost. Please try again later.",
};
export const designerWords = (reason: string) => WORDS[reason] ?? "That did not work just now. Nothing you wrote is lost. Please try again in a moment.";

// The same website the builder makes from a finished design (scripts/test-site-designer-page.mjs compares the two).
export function designPreview(design: ClientDesign, business: DesignerView["business"], contact = { phone: "", email: "" }): PreviewConfig {
  const options = finishDesign(siteOptionsFrom(design), { businessName: business.name, businessType: business.type }); const { copy } = design; const words = normalizePageCopy(copy);
  return {
    business: { name: business.name || "Your business", type: business.type, serviceArea: business.area, ...contact },
    brand: { eyebrow: copy.eyebrow, headline: copy.headline, subheadline: copy.subheadline, primaryCta: copy.button, secondaryCta: "View Services" },
    services: copy.services.map((s) => ({ title: s.name, description: s.text })), trust: { points: copy.strengths }, about: { heading: words.aboutHeading || `About ${business.name}`, body: copy.about },
    design: { themeKey: "midnight_blue", colorMode: options.color_mode, logoSpot: options.logo_spot as PlacedLogoSpot, styleKey: "modern", mix: options.design },
    pageCopy: words, sections: planSections(design, business.pages),
  };
}
