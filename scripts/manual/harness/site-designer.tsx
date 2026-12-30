// Manual-testing harness (never part of the production build): the "Design my website" page with the REAL step rules (ai-designer-steps.mjs), a pretend AI and a pretend database.
// The made-up client is the driving school (scripts/fixtures/drawn-driving), its drawing is the handmade one that drawn-pictures.json (made by scripts/manual/site-designer-e2e.mjs, not in git) holds with its pictures.
// ?stop=allowance_used (or not_paid) stops at the first AI call; ?stopat=2 says at which call, ?stopdraw=1 at the drawing. ?slow=ms makes the AI slow. ?fail=1: no drawing is good enough. ?mic=1 adds a pretend
// microphone: window.__say(words). A drawing takes two looks here, one look every 0.4 seconds.
import { createRoot } from "react-dom/client";
import "../../../src/styles/agencyStyles";
import { ClientWebsiteDesigner } from "../../../src/pages/ClientWebsiteDesigner";
import { createSiteDesigner } from "../../../src/lib/siteDesigner";
// @ts-expect-error plain module without types, only used here
import { designStep } from "../../../supabase/functions/_shared/ai-designer-steps.mjs";
// @ts-expect-error plain module without types, only used here
import { parse } from "acorn";

const params = new URLSearchParams(window.location.search);
const shared = window as unknown as Record<string, unknown>;
document.documentElement.dataset.ui = "agency";
const { facts, ideas, drawing, changed } = await (await fetch("/scripts/manual/harness/drawn-pictures.json")).json();
const calls: string[] = []; const messages: string[] = []; let asked = 0;
shared.__words = facts.words; shared.__calls = calls; shared.__messages = messages;
const saved = "harness-work"; // a reload goes on where it was, like the real database
const read = () => JSON.parse(sessionStorage.getItem(saved) ?? "null");
// Too big for the browser's storage, so only which drawing it is goes in there.
const slot = (which: string, value?: string | null) => { if (value === undefined) return sessionStorage.getItem(`harness-${which}`); if (value === null) sessionStorage.removeItem(`harness-${which}`); else sessionStorage.setItem(`harness-${which}`, value); return value; };

class PretendMicrophone {
  onresult: ((event: unknown) => void) | null = null; onerror = null; onend: (() => void) | null = null; private heard: unknown[] = [];
  start() { shared.__say = (words: string) => { this.heard.push(Object.assign([{ transcript: words }], { isFinal: true })); this.onresult?.({ resultIndex: this.heard.length - 1, results: [...this.heard] }); }; }
  stop() { this.onend?.(); }
  abort() { this.onend?.(); }
}
shared.SpeechRecognition = shared.webkitSpeechRecognition = params.get("mic") ? PretendMicrophone : undefined;

const { name, type, area, services, goals } = facts;
const copy = (value: unknown) => JSON.parse(JSON.stringify(value));
async function pretendAi(request: { step: string }) {
  asked += 1; await new Promise((done) => window.setTimeout(done, Number(params.get("slow") ?? 150)));
  if (params.get("stop") && asked >= Number(params.get("stopat") ?? 1)) return { state: "stopped", reason: params.get("stop") };
  if (request.step === "questions") return { state: "answered", output: { questions: [{ question: "What do people say after their first lesson?", hint: "One sentence, the way they say it." }, { question: "How do you start with someone who is really scared?", hint: "The first ten minutes, step by step." }] } };
  if (request.step === "ideas") return { state: "answered", output: copy(ideas) };
  return { state: "answered", output: { first_look: "A small red car on a parking lot.", problems: [] } };
}
const room = {
  open: async () => { slot("looks", "0"); slot("packed", "drawing"); return { session: "harness-room", files: [] }; }, find: async () => "", allow: async () => undefined, stop: async () => undefined, close: async () => undefined,
  look: async () => { const looks = Number(slot("looks")) + 1; slot("looks", String(looks)); return { state: looks > 2 ? "waiting" : "working", cents: 100 }; },
  collect: async (_id: string, seen: string) => { const packed = slot("packed"); return packed && packed !== seen ? { id: packed, drawing: params.get("fail") ? { files: { "page.html": "<script>" } } : packed.startsWith("changed") ? changed : drawing } : null; },
  say: async () => { slot("looks", "0"); slot("packed", `${slot("packed")?.startsWith("changed") ? slot("packed") : "changed"}+`); },
};
const kinds: Record<string, unknown> = {}; // what was put this time; after a reload the drawing of that kind is made again from the file
const designer = createSiteDesigner({ invoke: async (_name, { body }) => {
  calls.push(String(body.action));
  const whole = (kind: string | null) => (kind === null ? null : kinds[kind] ?? { ...(kind === "changed" ? changed : drawing), look: JSON.parse(drawing.files["look.json"]), mark: { v: 2, gist: "", prints: drawing.prints, code: [], fonts: [], colors: [], runs: [] } });
  const store = { put: async (value: { files: Record<string, string> }) => { const kind = value.files["page.html"] === changed.files["page.html"] ? "changed" : "drawing"; kinds[kind] = value; slot("new", kind); }, take: async () => { slot("kept", slot("new") ?? null); slot("new", null); }, drop: async () => { slot("new", null); }, get: async (which: string) => whole(slot(which) ?? null) };
  const data = await designStep(body, { business: { name, type, area, services, goals, parts: {} }, work: read(), save: async (work: unknown) => sessionStorage.setItem(saved, JSON.stringify(work)), ask: pretendAi, others: async () => [], hold: async () => (params.get("stopdraw") ? "allowance_used" : ""), settle: async () => undefined, room, parse, store });
  return { data, error: null };
} });
const soon = () => new Promise<void>((done) => { window.setTimeout(done, 400); });
const db = { rpc: async (fn: string, args?: Record<string, unknown>) => {
  if (fn === "send_client_portal_message") { messages.push(String(args?.message_text)); return { data: null, error: null }; }
  return { data: { on: true, paid: true, used_percent: 100, starts_again: "2027-01-09T00:00:00Z", pack_price_cents: null }, error: null };
} };
createRoot(document.getElementById("root")!).render(<ClientWebsiteDesigner db={db} designer={params.get("off") ? null : designer} pause={soon} />);
