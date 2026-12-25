// Manual-testing harness (never part of the production build): the "Design my website" page with the REAL step rules (ai-designer-steps.mjs), a pretend AI and a pretend database.
// The pretend AI answers with the made-up businesses in scripts/fixtures/ai-designer/samples.mjs. ?who=oysters (three designs), driving or upholstery. ?tier=growth adds the About page.
// ?stop=allowance_used (or not_paid) stops at the first AI call; ?stopat=3 says at which call. ?slow=ms makes the AI slow. ?mic=1 adds a pretend microphone: window.__say(words).
import { createRoot } from "react-dom/client";
import "../../../src/styles/agencyStyles";
import { ClientWebsiteDesigner } from "../../../src/pages/ClientWebsiteDesigner";
import { createSiteDesigner } from "../../../src/lib/siteDesigner";
// @ts-expect-error plain module without types, only used here
import { designStep } from "../../../supabase/functions/_shared/ai-designer-steps.mjs";
// @ts-expect-error plain module without types, only used here
import { SAMPLES } from "../../fixtures/ai-designer/samples.mjs";

const params = new URLSearchParams(window.location.search);
const shared = window as unknown as Record<string, unknown>;
document.documentElement.dataset.ui = "agency";
const sample = SAMPLES[params.get("who") ?? "oysters"];
const calls: string[] = []; const messages: string[] = []; let asked = 0; let shown = 0;
shared.__words = sample.facts.words; shared.__calls = calls; shared.__messages = messages;
const saved = "harness-work"; // a reload goes on where it was, like the real database
const read = () => JSON.parse(sessionStorage.getItem(saved) ?? "null");

class PretendMicrophone {
  onresult: ((event: unknown) => void) | null = null; onerror = null; onend: (() => void) | null = null; private heard: unknown[] = [];
  start() { shared.__say = (words: string) => { this.heard.push(Object.assign([{ transcript: words }], { isFinal: true })); this.onresult?.({ resultIndex: this.heard.length - 1, results: [...this.heard] }); }; }
  stop() { this.onend?.(); }
  abort() { this.onend?.(); }
}
shared.SpeechRecognition = shared.webkitSpeechRecognition = params.get("mic") ? PretendMicrophone : undefined;

const pages = params.get("tier") === "growth" ? ["home", "services", "about", "contact"] : ["home", "services", "contact"];
const { name, type, area, services, goals, brandColor } = sample.facts;
const copy = (value: unknown) => JSON.parse(JSON.stringify(value));
async function pretendAi(request: { step: string }) {
  asked += 1; await new Promise((done) => window.setTimeout(done, Number(params.get("slow") ?? 150)));
  if (params.get("stop") && asked >= Number(params.get("stopat") ?? 1)) return { state: "stopped", reason: params.get("stop") };
  if (request.step === "questions") return { state: "answered", output: { questions: sample.questions } };
  if (request.step === "design") { shown += 1; return { state: "answered", output: copy(sample.designs[(read()?.designs?.length ?? shown - 1) % sample.designs.length]) }; }
  const work = read(); const now = copy(work.designs[work.picked]); now.copy.eyebrow = "Changed just for you"; // the change every wish gets here
  return { state: "answered", output: { said: "The small line above the headline is new.", design: now } };
}
const designer = createSiteDesigner({ invoke: async (_name, { body }) => {
  calls.push(String(body.action));
  const data = await designStep(body, { business: { name, type, area, services, goals, brandColor, pages }, work: read(), save: async (work: unknown) => sessionStorage.setItem(saved, JSON.stringify(work)), ask: pretendAi, others: async () => [] });
  return { data, error: null };
} });
const db = { rpc: async (fn: string, args?: Record<string, unknown>) => {
  if (fn === "send_client_portal_message") { messages.push(String(args?.message_text)); return { data: null, error: null }; }
  return { data: { on: true, paid: true, used_percent: 100, starts_again: "2027-01-09T00:00:00Z", pack_price_cents: null }, error: null };
} };
createRoot(document.getElementById("root")!).render(<ClientWebsiteDesigner db={db} designer={params.get("off") ? null : designer} />);
