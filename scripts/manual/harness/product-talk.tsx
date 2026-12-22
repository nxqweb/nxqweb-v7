// Manual-testing harness (never part of the production build): "Tell us about your products" with an in-memory database. ?mic=1 adds a pretend microphone that
// says window.__say(words). ?limit=1 lets one product through and then answers with the plan's monthly limit.
import { createRoot } from "react-dom/client";
import "../../../src/styles/nxq.css";
import "../../../src/styles/portal-premium.css";
import "../../../src/styles/portal-polish.css";
import "../../../src/styles/final-frontend-polish.css";
import "../../../src/styles/plan-forms.css";
import "../../../src/styles/nxqx-neural-glass.css";
import "../../../src/styles/premium-v2.css";
import { ProductTalkBox } from "../../../src/components/ProductTalkBox";
import { createTalkGateway } from "../../../src/lib/talkToAdd";

const params = new URLSearchParams(window.location.search);
const saved: unknown[] = [];
const shared = window as unknown as Record<string, unknown>;
shared.__saved = saved;

type Heard = { resultIndex: number; results: unknown };
class PretendMicrophone {
  onresult: ((event: Heard) => void) | null = null; onerror = null; onend: (() => void) | null = null;
  private heard: unknown[] = [];
  start() { shared.__say = (words: string, done = true) => { const result = Object.assign([{ transcript: words }], { isFinal: done }); this.onresult?.({ resultIndex: this.heard.length, results: [...this.heard, result] }); if (done) this.heard.push(result); }; shared.__pause = () => this.onend?.(); }
  stop() { this.onend?.(); }
  abort() { this.onend?.(); }
}
shared.SpeechRecognition = shared.webkitSpeechRecognition = params.get("mic") ? PretendMicrophone : undefined;

const gateway = createTalkGateway({ rpc: async (name, args) => {
  if (name === "get_my_commerce_categories") return { data: [{ id: "c1", name: "Candles" }], error: null };
  if (name === "save_my_commerce_category") return { data: { id: "c2" }, error: null };
  if (name === "assign_my_commerce_product_category") return { data: {}, error: null };
  if (params.get("limit") && saved.length >= 1) return { data: null, error: { message: "Monthly Commerce product limit reached (1). Existing items can still be edited." } };
  saved.push(args?.product_payload);
  return { data: { id: `p${saved.length}`, status: "draft" }, error: null };
} });

createRoot(document.getElementById("root") as HTMLElement).render(
  <main className="nxq-page"><section className="portal-shell">
    <ProductTalkBox gateway={gateway} existingNames={["Lavender soap bar"]} renderPhotos={(id) => <div className="empty-state" data-testid="photos">Photo upload for {id} (the real one needs the database)</div>} />
  </section></main>);
