import { createClient } from "../_shared/database-client.ts";
import { anthropicOutput, anthropicPayload } from "../_shared/anthropic-messages.ts";
import { aiAnswer, aiCall, aiSettings, resolveAi } from "../_shared/ai-provider.ts";
import { sanitizeAuditFinding, validateOutreachDraft } from "../_shared/outreach-compliance.ts";
import { AI_DATA_RULE } from "../_shared/hidden-instructions.mjs";
import { withTwoStep } from "../_shared/two-step.ts";
import { publicKey, serverKey } from "../_shared/database-keys.ts";

const jsonHeaders = { "Content-Type": "application/json" };
function response(body: unknown, status = 200) { return new Response(JSON.stringify(body), { status, headers: jsonHeaders }); }
function secret(name: string) { const value = Deno.env.get(name)?.trim(); if (!value) throw new Error(`Missing protected secret: ${name}`); return value; }
function text(value: unknown, max: number) { return typeof value === "string" ? value.trim().slice(0, max) : ""; }
function deterministic(name: string, city: string, findings: string[]) {
  const observation = findings[0] || "I could not find a clear, mobile-friendly path for customers to request service";
  return { subject: `A website idea for ${name}`, body: `Hi ${name} team,\n\nI reviewed the public information available for your business${city ? ` in ${city}` : ""}. ${observation}.\n\nTerium Web, a branch of Terium, builds and manages professional business websites, including the setup, updates, hosting, and lead-ready contact experience. If improving that part of your business is a priority, I can send a short plan based only on the services and facts you approve.\n\nWould you like me to send it?`, ai_used: false };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return response({ ok: false, error: "Method not allowed." }, 405);
  try {
    const admin = createClient(secret("SUPABASE_URL"), serverKey(), { auth: { persistSession: false } });
    const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || "";
    const user = await withTwoStep(req, admin.auth.getUser(token));
    if (user.error || !user.data.user) return response({ ok: false, error: "Authentication required." }, 401);
    const owner = await admin.from("owner_users").select("id").eq("auth_user_id", user.data.user.id).maybeSingle();
    if (owner.error || !owner.data) return response({ ok: false, error: "Owner access required." }, 403);
    const userClient = createClient(secret("SUPABASE_URL"), publicKey(), { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
    const body = await req.json() as { prospect_id?: string; sequence_step?: number };
    if (!body.prospect_id) throw new Error("prospect_id is required.");
    const prospect = await admin.from("nxq_sales_prospects").select("id,business_name,niche_key,city,state_region,website_url,website_audit_summary,status,source_provider").eq("id", body.prospect_id).single();
    if (prospect.error || !prospect.data) throw new Error("Prospect not found.");
    if (prospect.data.status === "do_not_contact") throw new Error("This prospect is on the do-not-contact list.");
    const findings = Array.isArray(prospect.data.website_audit_summary?.findings) ? prospect.data.website_audit_summary.findings.map(sanitizeAuditFinding).filter(Boolean).slice(0, 5) : [];
    let draft = deterministic(prospect.data.business_name, prospect.data.city || "", findings);
    const { ai } = resolveAi(aiSettings((name) => Deno.env.get(name)));
    if (ai && prospect.data.source_provider !== "zero_key_fictional") {
      const costReservationKey = `sales-outreach-draft:${prospect.data.id}:${crypto.randomUUID()}`;
      const costReservation = await admin.rpc("nxq_reserve_platform_usage", {
        target_operation_key: "sales_outreach_ai_draft",
        target_estimated_cost_cents: 10,
        target_idempotency_key: costReservationKey,
        target_metadata: { prospect_id: prospect.data.id },
      });
      if (costReservation.error || costReservation.data?.allowed !== true) {
        return response({ ok: false, blocked: true, error: "AI outreach drafting is blocked by the protected platform cost budget." }, 409);
      }
      const system = ["Write one short, truthful first email from Terium Web to a business.", "Use only supplied facts.", "Do not claim guaranteed results.", "Describe Terium as a premium done-for-you website service, not an AI product.", "Ask one low-pressure question.", "No markdown.", AI_DATA_RULE].join("\n");
      const facts = { business_name: prospect.data.business_name, niche: prospect.data.niche_key, city: prospect.data.city, state: prospect.data.state_region, website: prospect.data.website_url, factual_findings: findings };
      const schema = { type: "object", properties: { subject: { type: "string" }, body: { type: "string" } }, required: ["subject", "body"], additionalProperties: false };
      const payload = anthropicPayload({ model: ai.model, system, user: JSON.stringify(facts), schema, maxTokens: 2_500 });
      const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 20_000);
      try {
        const answer = await fetch(ai.url, { ...aiCall(ai, { ...payload, output_config: { ...payload.output_config, effort: "low" } }), signal: controller.signal });
        if (answer.ok) {
          const parsed = JSON.parse(anthropicOutput(aiAnswer(ai, await answer.json()), "refused")) as { subject?: unknown; body?: unknown };
          const subject = text(parsed.subject, 180); const message = text(parsed.body, 5000);
          if (subject && message) draft = { subject, body: message, ai_used: true };
        }
      } catch {
        // No usable answer in time: the written draft above is used.
      } finally {
        clearTimeout(timeout);
        await admin.rpc("nxq_finalize_platform_usage", {
          target_idempotency_key: costReservationKey,
          target_actual_cost_cents: 10,
        });
      }
    }
    // Compliance gate: an AI draft that fails the checks is replaced by the deterministic draft;
    // a draft that still fails is blocked. Nothing is sent from this function either way.
    const allowedLiterals = [prospect.data.business_name, prospect.data.city || ""];
    let complianceCheck = validateOutreachDraft(draft, { allowedLiterals });
    if (!complianceCheck.ok && draft.ai_used) {
      draft = deterministic(prospect.data.business_name, prospect.data.city || "", findings);
      complianceCheck = validateOutreachDraft(draft, { allowedLiterals });
    }
    if (!complianceCheck.ok) {
      return response({ ok: false, blocked: true, error: "The outreach draft failed compliance checks and was not created.", reasons: complianceCheck.reasons, messages_sent: 0 }, 422);
    }
    const step = Math.min(Math.max(Number(body.sequence_step) || 1, 1), 3);
    const created = await userClient.rpc("owner_create_sales_outreach_draft", { target_prospect_id: prospect.data.id, target_channel: "email", target_sequence_step: step, target_subject: draft.subject, target_body: draft.body, target_scheduled_for: null });
    if (created.error) throw new Error(created.error.message);
    return response({ ok: true, draft: created.data, ai_used: draft.ai_used, zero_key_fallback: !draft.ai_used, status: "needs_review", messages_sent: 0 });
  } catch (error) { return response({ ok: false, error: error instanceof Error ? error.message : "Outreach drafting failed." }, 400); }
});
