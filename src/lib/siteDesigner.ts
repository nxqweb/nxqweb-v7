// "Design my website": a paying client describes the site they want, answers up to three short questions, picks one of three ideas, and Claude draws their home page from zero. That can take up to an
// hour and goes on when the page is closed. This file talks to the design-client-site function. The rules (limits, money, checks) are on the server; nothing here can go around them.
import { LIMITS } from "../../supabase/functions/_shared/design-parts.mjs";

export const designerLimits = LIMITS;
export type SiteIdea = { name: string; see: string; scroll: string; look: string; why: string };
export type SitePictures = { wide: string[]; phone: string[] };
export type DesignerStep = "describe" | "questions" | "ideas" | "choose" | "drawing" | "drawn" | "done";
export type DesignerWork = { kind: "first" | "change"; minutes: number; stage: "drawing" | "fixing" | "polishing" };
export type DesignerView = {
  step: DesignerStep; business: { name: string; type: string; area: string }; words: string; likes: string; questions: { question: string; hint: string }[]; answers: string[];
  ideas: SiteIdea[]; picked: number; moreIdeas: boolean; working: DesignerWork | null; offer: boolean; roundsLeft: number;
};
// again: the server wants the same request once more. reason: why it stopped. view: null when the server could not say where things stand. pictures: only after "show".
export type DesignerAnswer = { ok: boolean; reason: string; again: boolean; view: DesignerView | null; pictures: SitePictures | null };
export type DesignerAsk = { action: "state" | "ideas" | "look" | "finish" } | { action: "describe"; words: string; likes: string } | { action: "answer"; answers: string[] } | { action: "other_ideas"; wish: string } | { action: "choose"; index: number } | { action: "change"; wish: string } | { action: "keep"; which: "new" | "old" } | { action: "show"; which: "new" | "kept" };
export type SiteDesigner = (ask: DesignerAsk) => Promise<DesignerAnswer>;

const STEPS: DesignerStep[] = ["describe", "questions", "ideas", "choose", "drawing", "drawn", "done"];
const text = (value: unknown) => (typeof value === "string" ? value : "");
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const record = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? value : {}) as Record<string, unknown>;
const count = (value: unknown) => (Number.isInteger(value) ? value as number : 0);
const pictures = (value: unknown): SitePictures | null => { const only = (v: unknown) => list(v).filter((p): p is string => typeof p === "string" && /^\/9j\/[A-Za-z0-9+/=]+$/.test(p)); const p = { wide: only(record(value).wide), phone: only(record(value).phone) }; return p.wide.length || p.phone.length ? p : null; };

export function readDesignerAnswer(raw: unknown): DesignerAnswer {
  const r = record(raw); const business = record(r.business); const work = record(r.working);
  const answer = { ok: r.ok === true, reason: text(r.reason) || (r.ok === true ? "" : "unavailable"), again: r.again === true, pictures: pictures(r.pictures) };
  if (!STEPS.includes(r.step as DesignerStep)) return { ...answer, view: null };
  return { ...answer, view: {
    step: r.step as DesignerStep, business: { name: text(business.name), type: text(business.type), area: text(business.area) }, words: text(r.words), likes: text(r.likes),
    questions: list(r.questions).map((q) => ({ question: text(record(q).question), hint: text(record(q).hint) })), answers: list(r.answers).map(text),
    ideas: list(r.ideas).map((i) => { const idea = record(i); return { name: text(idea.name), see: text(idea.see), scroll: text(idea.scroll), look: text(idea.look), why: text(idea.why) }; }), picked: Number.isInteger(r.picked) ? r.picked as number : -1, moreIdeas: r.more_ideas === true,
    working: r.working ? { kind: work.kind === "change" ? "change" : "first", minutes: count(work.minutes), stage: work.stage === "fixing" || work.stage === "polishing" ? work.stage : "drawing" } : null, offer: r.offer === true, roundsLeft: count(r.rounds_left),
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

// The ideas are asked for once more when the first answer was sent back, never more often.
export async function askForIdeas(ask: SiteDesigner): Promise<DesignerAnswer> {
  const first = await ask({ action: "ideas" });
  return first.ok && first.again ? ask({ action: "ideas" }) : first;
}
const wait = (ms: number) => new Promise<void>((done) => { setTimeout(done, ms); });
export const LOOK_EVERY = 20_000; export const LOOKS = 600; // a drawing has a time limit on the server; this only makes sure that a forgotten tab stops asking after a few hours
// Looks how the drawing is doing until it is finished or it stopped. Two answers in a row that never came are not the end: the drawing goes on without this page.
export async function watchDrawing(ask: SiteDesigner, onAnswer: (answer: DesignerAnswer) => void, wanted: () => boolean, pause = wait): Promise<void> {
  for (let looks = 0, lost = 0; looks < LOOKS && wanted(); looks += 1) {
    await pause(LOOK_EVERY); if (!wanted()) return;
    const answer = await ask({ action: "look" }); if (!wanted()) return;
    if (answer.reason === "busy") continue;
    if (!answer.view) { lost += 1; if (lost < 6) continue; }
    else lost = 0;
    onAnswer(answer);
    if (!answer.ok || !answer.view?.working) return;
  }
}

// Why something stopped, in plain words. The first list opens the "not part of your plan" window; the second is only a sentence.
export const PAID_REASONS = ["allowance_used", "feature_share_used", "rounds_used", "calls_used"] as const;
export type PaidReason = (typeof PAID_REASONS)[number];
export const isPaidReason = (reason: string): reason is PaidReason => (PAID_REASONS as readonly string[]).includes(reason);
const WORDS: Record<string, string> = {
  too_short: "Tell us a little more, so there is something to work with. A few sentences are enough.",
  not_paid: "Your website starts as soon as your first payment is in.",
  no_plan: "Pick your plan first. Then your website can start.",
  setup_first: "Fill in your business name, what you do and your services first. Your website is made from those.",
  busy: "This is still being worked on, maybe in another tab. Give it a minute.",
  idea_taken: "Someone else's website came too close to this idea in the meantime, and no two sites from us may look alike. Please pick another one.",
  change_failed: "That change did not come out well enough to show you, so your page stays as it was. It did not count. Try saying it another way.",
  no_design: "This did not come out good enough to show you, so we stopped. Pick another idea, or ask your team to take over.",
  not_possible: "That is not possible right now. Reload the page to see where things stand.",
  already_started: "Your website is already being made from what you wrote before. You can ask for changes when it is drawn.",
  finished: "Your website is already on its way to your team.",
  sign_in: "You were signed out. Please sign in again.",
  client_not_allowed: "Your account cannot use this right now. Your team can tell you why.",
  off: "This is not switched on yet.", switched_off: "This is taking a break right now. Nothing you wrote is lost. Please try again later.",
};
export const designerWords = (reason: string) => WORDS[reason] ?? "That did not work just now. Nothing you wrote is lost. Please try again in a moment.";
