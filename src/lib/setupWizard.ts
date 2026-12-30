// The setup wizard's rules: which step holds which answer, what is still missing, and the one-tap answers. Pure, tested in scripts/test-setup-wizard.mjs.
import { listFromAnswer, servicesFromAnswer } from "./sitePreview.ts";

export type SetupStep = 1 | 2 | 3 | 4 | 5;
export const SETUP_STEPS: { step: SetupStep; title: string; hint: string; minutes: number }[] = [
  { step: 1, title: "Your business", hint: "What you do and who you help.", minutes: 3 },
  { step: 2, title: "Contact and hours", hint: "How customers reach you. Only the phone is needed.", minutes: 1 },
  { step: 3, title: "Style", hint: "Tap a look and watch your site change.", minutes: 2 },
  { step: 4, title: "Pages and pictures", hint: "What goes on the site, plus your logo and photos.", minutes: 3 },
  { step: 5, title: "Review and send", hint: "Check it over, then send it to your team.", minutes: 1 },
];
export const FIRST_STEP: SetupStep = 1;
export const LAST_STEP: SetupStep = 5;

export function normalizeStep(value: unknown): SetupStep {
  return typeof value === "number" && Number.isInteger(value) && value >= FIRST_STEP && value <= LAST_STEP ? (value as SetupStep) : FIRST_STEP;
}

// "About 6 minutes left", counting the step the client is on.
export function minutesLeft(step: SetupStep) {
  return SETUP_STEPS.filter((item) => item.step >= step).reduce((total, item) => total + item.minutes, 0);
}

export type RequiredAnswers = { industry: string; services: string; brandNotes: string; locations: string; businessPhone: string; styleDirection: string; pagesNeeded: string };
export type MissingAnswer = { step: SetupStep; fieldId: string; label: string };
const REQUIRED: (MissingAnswer & { key: keyof RequiredAnswers })[] = [
  { key: "industry", step: 1, fieldId: "industry", label: "What kind of business it is" },
  { key: "services", step: 1, fieldId: "services", label: "What you sell or do" },
  { key: "brandNotes", step: 1, fieldId: "brand-notes", label: "Why customers pick you" },
  { key: "locations", step: 1, fieldId: "locations", label: "Where you work" },
  { key: "businessPhone", step: 2, fieldId: "business-phone", label: "Your business phone" },
  { key: "styleDirection", step: 3, fieldId: "style-direction", label: "Your style in a few words" },
  { key: "pagesNeeded", step: 4, fieldId: "pages-needed", label: "The pages you want" },
];
// The same answers the send button insists on, so the last step can list them before anyone presses it. (The agreement and signature sit right on the last step.)
export function missingAnswers(answers: RequiredAnswers): MissingAnswer[] {
  return REQUIRED.filter((item) => !answers[item.key].trim()).map(({ step, fieldId, label }) => ({ step, fieldId, label }));
}

// The website shows up to this many services (scripts/test-setup-wizard.mjs checks it against the builder). Every comma or new line starts a new one, so the form reads the
// list back to the client before they send it.
export const MAX_SITE_SERVICES = 8;
export function servicesRead(text: string) {
  const all = servicesFromAnswer(text);
  return { shown: all.slice(0, MAX_SITE_SERVICES), left: all.slice(MAX_SITE_SERVICES) };
}

export const STYLE_WORDS = ["Clean", "Modern", "Bold", "Elegant", "Friendly", "Warm", "Classic", "Playful", "Minimal"];
export const PAGE_WORDS = ["Home", "Services", "About", "Contact", "Gallery", "Reviews", "FAQ", "Service areas"];

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
export function hasAnswerWord(text: string, word: string) {
  return listFromAnswer(text).some((item) => same(item, word));
}
// Tapping a word adds it to the end of the box, tapping it again takes it out. Whatever else the client typed stays exactly as it is.
export function toggleAnswerWord(text: string, word: string) {
  if (!hasAnswerWord(text, word)) return text.trim() ? `${text.trimEnd().replace(/,$/, "")}, ${word}` : word;
  const parts = text.split(/([\n,;\u2022|])/);
  const kept: string[] = [];
  for (let index = 0; index < parts.length; index += 2) {
    if (same(parts[index].trim(), word)) continue;
    if (kept.length) kept.push(parts[index - 1] ?? ",");
    kept.push(kept.length ? parts[index] : parts[index].trimStart());
  }
  return kept.join("").trimEnd();
}

export function planPagesSentence(planLabel: string, pageLabels: string[]) {
  const pages = pageLabels.length > 1 ? `${pageLabels.slice(0, -1).join(", ")} and ${pageLabels[pageLabels.length - 1]}` : pageLabels.join("");
  return `Your ${planLabel} plan builds these pages: ${pages}. Anything else you ask for is a request your team looks at with you.`;
}
