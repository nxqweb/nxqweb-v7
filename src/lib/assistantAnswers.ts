// The portal assistant's instant answers. This is a prepared list of plain-words answers matched against what the client typed, NOT a live AI model:
// it never invents anything, and anything it cannot answer (or that needs a person: billing, cancelling, privacy requests) is offered to the Terium team
// instead. The answers themselves are in assistantFaq.ts. A real AI can be plugged in later by replacing answerQuestion() only; the chat screen does not change.
import { tokens } from "../../supabase/functions/_shared/assistant-match.mjs";
import { faq, type AssistantLink, type FaqEntry } from "./assistantFaq.ts";
export { faq, type AssistantLink, type FaqEntry };
export type AssistantChoice = { id: string; title: string };
/** `sure`: the client's own words fit the prepared answer well. Only then the AI helper (when it is on) is not asked. */
/** `choices`: the assistant is not sure and asks which one is meant, instead of guessing. */
export type AssistantReply = { text: string; link?: AssistantLink; steps?: AssistantLink; offerTeam: boolean; matched: string | null; choices?: AssistantChoice[]; sure?: boolean };

const normalize = (text: string) => ` ${text.toLowerCase().replace(/[^a-z0-9.\s]/g, " ").replace(/\s+/g, " ").trim()} `;

// A keyword counts when it appears as whole words (so "hi" never matches inside "which"). Longer phrases score higher than single words.
function score(question: string, entry: FaqEntry): number {
  let best = 0;
  for (const keyword of entry.keywords) {
    if (question.includes(` ${keyword} `) || (keyword.startsWith(".") && question.includes(keyword))) best = Math.max(best, keyword.split(" ").length);
  }
  return best;
}

export const noAnswerText = "I do not have an answer for that yet. I can send your question to the Terium team, and they will reply right here in your messages.";

const answered = (entry: FaqEntry): AssistantReply => ({ text: entry.answer, link: entry.link, ...(entry.steps ? { steps: { href: `/client/help#${entry.id}`, label: "Step by step" } } : {}), offerTeam: Boolean(entry.needsTeam), matched: entry.id });

function bestPhrase(asked: string): FaqEntry | null {
  let top: FaqEntry | null = null;
  let topScore = 0;
  for (const entry of faq) {
    const value = score(asked, entry);
    if (value > topScore) { top = entry; topScore = value; }
  }
  return top;
}

// One letter wrong, missing, doubled or swapped ("shiping", "categries"). Only for words long enough that this is not just another word.
function nearly(a: string, b: string): boolean {
  if (a === b || Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1 || a[0] !== b[0]) return false;
  let i = 0;
  while (a[i] === b[i] && i < a.length) i += 1;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || a.slice(i) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}
const knownWords = [...new Set(faq.flatMap((entry) => entry.keywords.flatMap((keyword) => keyword.split(" "))))].filter((word) => word.length >= 5);
const repaired = (asked: string) => ` ${asked.trim().split(" ").map((word) => (knownWords.includes(word) ? word : knownWords.find((known) => nearly(word, known)) ?? word)).join(" ")} `;

// Words too common in this list to say which answer is meant.
const wordsOf = new Map(faq.map((entry) => [entry.id, new Set(tokens(`${entry.title} ${entry.keywords.join(" ")}`))]));
const common = (word: string) => [...wordsOf.values()].filter((own) => own.has(word)).length > 4;
const vague = new Set(tokens("one more something somebody different another right look pick shop"));
function closeOnes(asked: string): AssistantChoice[] {
  const words = tokens(asked).filter((word) => !vague.has(word) && !common(word));
  if (!words.length) return [];
  return faq
    .map((entry) => ({ entry, shared: words.filter((word) => wordsOf.get(entry.id)?.has(word)).length }))
    .filter((one) => one.shared > 0 && one.entry.title)
    .sort((a, b) => b.shared - a.shared)
    .slice(0, 3)
    .map(({ entry }) => ({ id: entry.id, title: entry.title }));
}

export function answerQuestion(question: string): AssistantReply {
  const asked = normalize(question.replace(/['’]/g, ""));
  if (asked.trim().length < 2) return { text: "Type your question and I will do my best to help.", offerTeam: false, matched: null };
  const same = faq.find((entry) => entry.title && normalize(entry.title.replace(/['’]/g, "")) === asked);
  if (same) return { ...answered(same), sure: true };
  const fixed = repaired(asked);
  const top = bestPhrase(asked) ?? bestPhrase(fixed);
  if (top) return { ...answered(top), sure: Boolean(top.needsTeam) || score(fixed, top) >= 2 };
  const choices = closeOnes(fixed);
  if (choices.length) return { text: "I am not sure what you mean. Is it one of these? If not, I can send your question to the Terium team.", offerTeam: true, matched: null, choices };
  return { text: noAnswerText, offerTeam: true, matched: null };
}

/** The answer behind one of the offered questions. */
export function answerById(id: string): AssistantReply {
  const entry = faq.find((one) => one.id === id);
  return entry ? answered(entry) : { text: noAnswerText, offerTeam: true, matched: null };
}

/** Up to four questions that fit the page somebody is on: about this page first, then about its neighbors. */
export function questionsForPage(path: string): string[] {
  const about = (test: (href: string) => boolean) => faq.filter((entry) => entry.title && entry.link && test(entry.link.href)).map((entry) => entry.title);
  const section = path.split("/").slice(0, 3).join("/");
  const near = section.split("/").length > 2 ? about((href) => href === section || href.startsWith(`${section}/`)) : [];
  return [...new Set([...about((href) => href === path), ...near, "Where do I find a page?", "What do the plans cost?", "I want to cancel my plan", "I can't log in"])].slice(0, 4);
}

// Four questions that fit what this client has: nobody without a store is asked about products, and nobody with a live website how long it will take.
export function suggestedQuestions(has: { website: boolean; store: boolean; live: boolean }): string[] {
  return [
    ...(has.website && !has.live ? ["How long will my website take?"] : []),
    ...(has.website ? ["How do I change my website?"] : []),
    ...(has.store ? ["How do I add a product?", "How do I open my store?"] : []),
    ...(has.store && !has.website ? ["Where are my orders?"] : []),
    ...(has.website ? ["How do I connect my domain?"] : []),
    "What is SEO?",
  ].slice(0, 4);
}

// What the team receives when the client presses "Send to the Terium team": the question in the client's own words, clearly marked.
export const maxTeamQuestionLength = 1000;
// The page and the answer they already got travel along, so the person who replies does not have to ask for it.
export function teamMessage(question: string, context: { page?: string; told?: string | null } = {}): string {
  const told = faq.find((entry) => entry.id === context.told)?.title;
  const notes = [context.page && /^\/[a-z0-9/-]{1,80}$/i.test(context.page) ? `Page: ${context.page}` : "", told ? `Already answered: ${told}` : ""].filter(Boolean).join(". ");
  return `[Assistant question] ${question.replace(/\s+/g, " ").trim().slice(0, maxTeamQuestionLength)}${notes ? ` (${notes})` : ""}`;
}

// "Talk to a person" (audit P0, 2026-12-21): the client can write to the team directly, without the assistant having to fail first. Same portal
// message as the assistant's send button, clearly marked so the team sees it came straight from the client.
export function personMessage(text: string): string {
  return `[Message for the team] ${text.replace(/\s+/g, " ").trim().slice(0, maxTeamQuestionLength)}`;
}

// One-click "I have paid, please switch my plan on" from the plan step of the setup checklist (audit P0: the key moment had no way to reach a person).
export function activationRequestMessage(): string {
  return "[Activation request] I have paid for my plan. Please check the payment and switch my plan on so I can send my website setup.";
}
