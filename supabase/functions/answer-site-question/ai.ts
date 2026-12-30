// Connects the AI rules (./ai-core.ts) to the real database and the real AI. OFF unless SITE_ASSISTANT_AI_ENABLED is "true".
// Settings and the order to switch it on: docs/drafts/functions/site-assistant-ai/README.md.
import type { SupabaseClient } from "../_shared/database-client.ts";
import { aiAnswer, aiCall, resolveFeatureAi } from "../_shared/ai-provider.ts";
import { anthropicOutput } from "../_shared/anthropic-messages.ts";
import { answerWithAi, DEFAULT_MODEL, makePass, type AiAnswer, type AiDeps, type Called, type SiteContext } from "./ai-core.ts";

const AI_TIMEOUT_MS = 18_000; // the chat window waits 25 seconds
const ALLOWANCE_SHARE = 50; // percent of the client's monthly AI allowance visitors may use, so the rest stays free for the client's own design changes
const optional = (name: string) => Deno.env.get(name)?.trim() || "";
const provider = () => resolveFeatureAi((name) => Deno.env.get(name), "SITE_ASSISTANT_AI_MODEL", DEFAULT_MODEL).ai;

export function aiSwitchedOn(): boolean {
  return optional("SITE_ASSISTANT_AI_ENABLED").toLowerCase() === "true" && Boolean(provider() && optional("NXQ_LEAD_FINGERPRINT_SALT"));
}

// A pass only for a business that switched AI answers on. Null means the chat works without AI.
export async function chatPass(admin: SupabaseClient, formKey: string, formId: string, visitor: string): Promise<string | null> {
  const on = await admin.rpc("site_assistant_ai_on", { target_form_key: formKey });
  return !on.error && on.data === true ? await makePass(optional("NXQ_LEAD_FINGERPRINT_SALT"), formId, visitor) : null;
}

export type AskInput = { formKey: string; formId: string; clientId: string; visitor: string; question: string; earlier: unknown; pass: string };

export async function askAi(admin: SupabaseClient, input: AskInput): Promise<AiAnswer> {
  const ai = provider();
  if (!ai) return { kind: "none" };
  const deps: AiDeps = {
    // An AI of our own has no price list: it is counted at the price of our usual model, so the allowances and stops work the same. aiCall() puts in its real name.
    model: ai.claude ? ai.model : DEFAULT_MODEL,
    passSecret: optional("NXQ_LEAD_FINGERPRINT_SALT"),
    async within(limit, name, most, seconds, uses = 1) {
      const counted = await admin.rpc("nxq_reserve_ingress_capacity", {
        target_scope_key: `assistant:${input.formId}`, target_operation_key: `assistant_ai_${limit}_${name}`, target_identity_hash: limit === "visitor" ? input.visitor : "site",
        target_units: uses, target_limit_units: most, target_window_seconds: seconds,
      });
      return !counted.error && counted.data?.allowed === true; // a counter that cannot be read stops the AI, never the free answers
    },
    async context() {
      const found = await admin.rpc("site_assistant_ai_context", { target_form_key: input.formKey });
      const site = found.error ? null : found.data as SiteContext | null;
      return site && site.client_id === input.clientId ? site : null; // never another business's facts, even if a lookup went wrong
    },
    async hold(micros) {
      const key = crypto.randomUUID();
      const held = await admin.rpc("nxq_ai_hold", { target_client_id: input.clientId, target_feature: "site_assistant", target_max_micros: micros, target_hold_key: key, target_feature_share: ALLOWANCE_SHARE });
      return !held.error && held.data?.allowed === true && held.data?.repeated !== true ? key : null;
    },
    async settle(hold, micros) { await admin.rpc("nxq_ai_settle", { target_client_id: input.clientId, target_hold_key: hold, target_actual_micros: micros }); },
    async note(outcome) { await admin.rpc("site_assistant_ai_note", { target_client_id: input.clientId, outcome_value: outcome }); },
    async call(request): Promise<Called> {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);
      try {
        const answer = await fetch(ai.url, { ...aiCall(ai, request), signal: controller.signal });
        const body = await answer.text();
        if (!answer.ok) return { state: "refused" };
        const root = aiAnswer(ai, JSON.parse(body.slice(0, 64_000)));
        const usage = root.usage && typeof root.usage === "object" ? root.usage as Record<string, unknown> : null;
        try { return { state: "answered", output: JSON.parse(anthropicOutput(root, "refused")), usage }; } catch { return { state: "unusable", usage }; }
      } finally { clearTimeout(timer); }
    },
  };
  try { return await answerWithAi(input, deps); } catch {
    console.error("answer-site-question: an AI answer could not be finished."); // never the details: they could hold a visitor's words
    return { kind: "none" };
  }
}
