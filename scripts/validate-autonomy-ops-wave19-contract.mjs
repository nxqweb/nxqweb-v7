import fs from "node:fs";

const read = (path) => fs.readFileSync(path, "utf8");
const adapter = read("supabase/functions/generate-business-build-plan/index.ts");
const aiSwitch = read("supabase/functions/_shared/ai-provider.ts");
const worker = read("supabase/functions/prepare-build-plan/index.ts");
const migration = read("supabase/migrations/179_business_build_plan_ai_runtime_adapter.sql");
const deploy = read(".github/workflows/manual-supabase-stage.yml");
const edgeManifest = read("scripts/edge-function-manifest.mjs");

const checks = [
  ["Runtime adapter is a protected Edge function", adapter.includes('Deno.serve(async (request)') && adapter.includes("NXQ_BUILD_PLAN_AI_ADAPTER_TOKEN") && adapter.includes("constantTimeEqual")],
  ["Runtime accepts only the Business build-plan task", adapter.includes('enrich_business_build_plan_v1') && adapter.includes("Unsupported Terium AI task or schema version")],
  ["Runtime input has an explicit PII-minimizing allowlist", adapter.includes("allowedInputKeys") && !adapter.includes('\"contact_email\"') && !adapter.includes('\"contact_phone\"') && !adapter.includes('\"contact_name\"')],
  ["Runtime requires SHA-256 intake identity", adapter.includes('/^[a-f0-9]{64}$/') && adapter.includes("request_fingerprint")],
  ["Runtime independently matches service and page allowlists", adapter.includes("AI contract allowlists do not match the sanitized intake") && adapter.includes("sameStrings")],
  ["Runtime independently enforces Terium theme allowlist", adapter.includes("allowedThemeKeys") && adapter.includes("outside the Terium allowlist")],
  ["Provider endpoint is restricted to public credential-free HTTPS", aiSwitch.includes('import { requirePublicHttpsUrl } from "./outbound-security.ts"') && aiSwitch.includes("requirePublicHttpsUrl(settings.url || CLAUDE_ADDRESS") && adapter.includes("fetch(selected.ai.url")],
  ["Runtime takes its AI from the one switch: Claude, or an AI of our own", adapter.includes("resolveAi(settings)") && adapter.includes("aiCall(selected.ai") && aiSwitch.includes('"openai_chat_completions"') && !adapter.includes("openai_responses")],
  ["Every AI is held to the strict answer shape", adapter.includes("schema: buildOutputSchema(request)") && aiSwitch.includes("strict: true")],
  ["Provider timeout and payload sizes are bounded", adapter.includes("controller.abort(), 60_000") && adapter.includes("256_000") && adapter.includes("64_000")],
  ["Invalid Terium input cannot poison provider health", adapter.includes("Invalid Terium build-plan request") && adapter.includes("AI provider router configuration is invalid")],
  ["Refusal and incomplete responses fail closed", adapter.includes("AI provider refused") && adapter.includes("anthropicOutput(aiAnswer(")],
  ["Unexpected provider result shapes fail closed", adapter.includes("unexpected top-level shape") && adapter.includes("did not preserve the Terium schema and intake fingerprint")],
  ["Runtime records real provider-call heartbeat evidence", adapter.includes('workerName = "generate-business-build-plan"') && adapter.includes('provider_route: selected.route') && adapter.includes('provider_call_proven: selected.route === "external_provider"') && adapter.includes('local_adapter_call_proven: selected.route === "local_adapter"') && adapter.includes("last_request_fingerprint")],
  ["Runtime records provider health without exposing secret values", adapter.includes('provider_key", "business_build_plan_ai"') && !migration.includes("Bearer ")],
  ["Readiness requires adapter and downstream worker proof", migration.includes("adapter_heartbeat_ready") && migration.includes("provider_call_proven") && migration.includes("successful_enrichment_proven") && migration.includes("deterministic_merge_proven")],
  ["Missing runtime evidence remains unknown", migration.includes("case when ready_now then 'ready' else 'unknown' end")],
  ["Provider registry stores names instead of secret values", migration.includes("NXQ_AI_MODEL_PROVIDER_TOKEN") && migration.includes("required_secret_names")],
  ["Runtime adapter is included in guarded manual deployment", edgeManifest.includes('entry("generate-business-build-plan", false, "adapter-token")') && deploy.includes("scripts/edge-function-manifest.mjs --group=no-verify-jwt") && deploy.includes("workflow_dispatch")],
  ["Authoritative worker still performs deep independent validation", worker.includes("validateAiStrategy") && worker.includes("deterministic_safety_merge: true")],
];

let passed = 0;
for (const [label, ok] of checks) {
  if (ok) {
    console.log(`PASS  ${label}`);
    passed += 1;
  } else {
    console.error(`FAIL  ${label}`);
  }
}
console.log(`\n${passed}/${checks.length} autonomy ops wave-nineteen checks passed.`);
if (passed !== checks.length) process.exit(1);
