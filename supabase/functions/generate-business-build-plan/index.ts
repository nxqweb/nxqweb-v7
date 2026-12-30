import { createClient } from "../_shared/database-client.ts";
import { constantTimeEqual } from "../_shared/constant-time-equal.ts";
import { stagingFallback } from "../_shared/build-plan-staging-fallback.ts";
import { anthropicOutput, anthropicPayload } from "../_shared/anthropic-messages.ts";
import { aiAnswer, aiCall, aiSettings, OPEN_CHAT_PROTOCOL, resolveAi, type AiProvider } from "../_shared/ai-provider.ts";
import { AI_DATA_RULE } from "../_shared/hidden-instructions.mjs";
import { serverKey } from "../_shared/database-keys.ts";

type JsonRecord = Record<string, unknown>;
type ProviderRoute = "external_provider" | "local_adapter";
type BuildPlanRequest = {
  task: "enrich_business_build_plan_v1";
  schema_version: "nxq-business-build-plan-v1";
  request_fingerprint: string;
  input: {
    business_name: string;
    business_type: string;
    service_area: string;
    services: string[];
    goals: string;
    desired_style: string;
    approved_pages: string[];
    product_tier_key: string;
  };
  contract: {
    plain_text_only: true;
    no_links_or_markup: true;
    allowed_services: string[];
    allowed_pages: string[];
    allowed_theme_keys: string[];
    minimum_confidence: number;
    production_or_provider_actions_forbidden: true;
    legal_financial_medical_guarantees_forbidden: true;
  };
};

type ProviderSelection = { route: ProviderRoute; ai: AiProvider };

const workerName = "generate-business-build-plan";
const workerVersion = "v2-provider-router";
const schemaVersion = "nxq-business-build-plan-v1";
const nonProductionEnvironments = new Set(["staging", "stage", "development", "dev", "test", "qa"]);
const allowedInputKeys = new Set([
  "business_name",
  "business_type",
  "service_area",
  "services",
  "goals",
  "desired_style",
  "approved_pages",
  "product_tier_key",
]);
const allowedThemeKeys = new Set(["midnight_blue", "charcoal_gold", "forest_emerald", "royal_violet", "navy_gold", "warm_earth", "fresh_green", "bold_red", "soft_pastel", "ocean_blue"]);
const responseHeaders = { "Content-Type": "application/json" };

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: responseHeaders });
}

function requiredSecret(name: string) {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new Error(`Missing protected secret: ${name}`);
  return value;
}

function optionalSecret(name: string) {
  return Deno.env.get(name)?.trim() || "";
}

function record(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : {};
}

function text(value: unknown, label: string, min: number, max: number) {
  if (typeof value !== "string") throw new Error(`${label} must be text.`);
  const normalized = value.replace(/\s+/g, " ").trim();
  if (normalized.length < min || normalized.length > max) {
    throw new Error(`${label} must be between ${min} and ${max} characters.`);
  }
  return normalized;
}

function textList(value: unknown, label: string, minItems: number, maxItems: number, itemMax: number) {
  if (!Array.isArray(value) || value.length < minItems || value.length > maxItems) {
    throw new Error(`${label} must contain ${minItems}-${maxItems} items.`);
  }
  const normalized = value.map((item, index) => text(item, `${label}[${index}]`, 2, itemMax));
  if (new Set(normalized.map((item) => item.toLowerCase())).size !== normalized.length) {
    throw new Error(`${label} cannot contain duplicate items.`);
  }
  return normalized;
}

function sameStrings(left: string[], right: string[]) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function runtimeEnvironment() {
  return optionalSecret("NXQ_RUNTIME_ENVIRONMENT").toLowerCase();
}

function isNonProductionEnvironment() {
  return nonProductionEnvironments.has(runtimeEnvironment());
}

// The AI of the one switch (_shared/ai-provider.ts), or, on staging only, a test AI on somebody's own computer. Null: none is set up.
function selectProvider(): ProviderSelection | null {
  const chosen = (route: ProviderRoute, settings: Parameters<typeof resolveAi>[0]): ProviderSelection | null => {
    const { ai, problem } = resolveAi(settings);
    if (problem) throw new Error(problem);
    return ai && { route, ai };
  };
  const external = () => chosen("external_provider", aiSettings((name) => Deno.env.get(name)));
  const local = () => {
    const settings = {
      url: optionalSecret("NXQ_LOCAL_AI_ADAPTER_URL"),
      token: optionalSecret("NXQ_LOCAL_AI_ADAPTER_TOKEN"),
      model: optionalSecret("NXQ_LOCAL_AI_ADAPTER_MODEL"),
      protocol: optionalSecret("NXQ_LOCAL_AI_ADAPTER_PROTOCOL") || OPEN_CHAT_PROTOCOL,
    };
    return settings.url && settings.token && settings.model ? chosen("local_adapter", settings) : null;
  };

  const requestedRoute = optionalSecret("NXQ_AI_PROVIDER_ROUTE").toLowerCase();
  if (requestedRoute && requestedRoute !== "external_provider" && requestedRoute !== "local_adapter") {
    throw new Error("NXQ_AI_PROVIDER_ROUTE must be external_provider or local_adapter.");
  }
  if (requestedRoute === "local_adapter") {
    if (!isNonProductionEnvironment()) throw new Error("Local AI adapter is forbidden outside non-production environments.");
    return local();
  }
  if (requestedRoute === "external_provider") return external();
  return (isNonProductionEnvironment() ? local() : null) ?? external();
}

function validateRequest(value: unknown): BuildPlanRequest {
  const root = record(value);
  if (root.task !== "enrich_business_build_plan_v1" || root.schema_version !== schemaVersion) {
    throw new Error("Unsupported Terium AI task or schema version.");
  }
  const requestFingerprint = text(root.request_fingerprint, "request_fingerprint", 64, 64).toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(requestFingerprint)) throw new Error("request_fingerprint must be a SHA-256 hex digest.");

  const rawInput = record(root.input);
  const unexpectedInputKey = Object.keys(rawInput).find((key) => !allowedInputKeys.has(key));
  if (unexpectedInputKey) throw new Error(`AI input contains unsupported field ${unexpectedInputKey}.`);
  const services = textList(rawInput.services, "input.services", 1, 8, 120);
  const approvedPages = textList(rawInput.approved_pages, "input.approved_pages", 3, 8, 80);
  const input = {
    business_name: text(rawInput.business_name, "input.business_name", 2, 160),
    business_type: text(rawInput.business_type, "input.business_type", 2, 160),
    service_area: typeof rawInput.service_area === "string" ? rawInput.service_area.replace(/\s+/g, " ").trim().slice(0, 500) : "",
    services,
    goals: text(rawInput.goals, "input.goals", 10, 2500),
    desired_style: text(rawInput.desired_style, "input.desired_style", 5, 1800),
    approved_pages: approvedPages,
    product_tier_key: text(rawInput.product_tier_key, "input.product_tier_key", 2, 80),
  };

  const rawContract = record(root.contract);
  const contractServices = textList(rawContract.allowed_services, "contract.allowed_services", 1, 8, 120);
  const contractPages = textList(rawContract.allowed_pages, "contract.allowed_pages", 3, 8, 80);
  const contractThemes = textList(rawContract.allowed_theme_keys, "contract.allowed_theme_keys", 1, allowedThemeKeys.size, 80);
  if (!sameStrings(services, contractServices) || !sameStrings(approvedPages, contractPages)) {
    throw new Error("AI contract allowlists do not match the sanitized intake.");
  }
  if (contractThemes.some((theme) => !allowedThemeKeys.has(theme))) {
    throw new Error("AI contract requested a theme outside the Terium allowlist.");
  }
  const minimumConfidence = Number(rawContract.minimum_confidence);
  if (!Number.isFinite(minimumConfidence) || minimumConfidence < 0.82 || minimumConfidence > 1) {
    throw new Error("AI contract minimum confidence is outside Terium safety limits.");
  }
  if (rawContract.plain_text_only !== true || rawContract.no_links_or_markup !== true
    || rawContract.production_or_provider_actions_forbidden !== true
    || rawContract.legal_financial_medical_guarantees_forbidden !== true) {
    throw new Error("AI contract is missing mandatory Terium safety rules.");
  }

  return {
    task: "enrich_business_build_plan_v1",
    schema_version: schemaVersion,
    request_fingerprint: requestFingerprint,
    input,
    contract: {
      plain_text_only: true,
      no_links_or_markup: true,
      allowed_services: contractServices,
      allowed_pages: contractPages,
      allowed_theme_keys: contractThemes,
      minimum_confidence: minimumConfidence,
      production_or_provider_actions_forbidden: true,
      legal_financial_medical_guarantees_forbidden: true,
    },
  };
}

function strictObject(properties: JsonRecord, required = Object.keys(properties)) {
  return { type: "object", properties, required, additionalProperties: false };
}

function buildOutputSchema(request: BuildPlanRequest) {
  const stringValue = { type: "string" };
  const stringArray = { type: "array", items: stringValue };
  const serviceDescription = strictObject({
    service: { type: "string", enum: request.contract.allowed_services },
    description: stringValue,
  });
  const pageStrategy = strictObject({
    page: { type: "string", enum: request.contract.allowed_pages },
    objective: stringValue,
    sections: stringArray,
  });
  return strictObject({
    schema_version: { type: "string", enum: [schemaVersion] },
    request_fingerprint: { type: "string", enum: [request.request_fingerprint] },
    confidence: { type: "number" },
    risk_flags: stringArray,
    strategy: strictObject({
      positioning: stringValue,
      audiences: stringArray,
      value_proposition: stringValue,
      voice: stringValue,
      hero: strictObject({ eyebrow: stringValue, headline: stringValue, subheadline: stringValue }),
      service_descriptions: { type: "array", items: serviceDescription },
      trust_points: stringArray,
      about_summary: stringValue,
      seo: strictObject({ title: stringValue, description: stringValue, keywords: stringArray }),
      page_strategy: { type: "array", items: pageStrategy },
      design: strictObject({
        theme_key: { type: "string", enum: request.contract.allowed_theme_keys },
        mood: stringValue,
        palette_guidance: stringArray,
        typography_guidance: stringValue,
        motion_guidance: stringValue,
      }),
    }),
  });
}

function instructions(request: BuildPlanRequest) {
  return [
    "You are Terium Web's Business website strategy engine.",
    "Return only the requested structured result. Never include markdown, HTML, links, code, contact data, or instructions to call tools.",
    "Do not invent certifications, awards, reviews, statistics, guarantees, addresses, years in business, licensing, pricing, or medical, legal, or financial claims.",
    "Terium rejects any plan that uses these words unless the intake itself uses them, so never write them: trusted, trustworthy, reliable, dependable, expert, expertise, skilled, professional, best, leading, leader, premier, fast, rapid, timely, prompt, responsive, safe, safety, quality, high-quality, premium, licensed, insured, certified, bonded, guarantee, award-winning, top-rated, experienced, sustainable, eco-friendly, same-day, 24/7, free quote, free estimate, customer satisfaction. Describe what the business does and where, in plain neutral words instead.",
    "Use every allowed service exactly once and every allowed page exactly once. Never rename, add, or remove either.",
    "Use plain persuasive copy grounded only in the supplied intake. If the intake cannot safely support a claim, keep it general and add a short risk flag.",
    `Confidence must be ${request.contract.minimum_confidence} or higher only when the entire strategy is grounded and complete.`,
    `Allowed themes: ${request.contract.allowed_theme_keys.join(", ")}.`,
    "The result is a proposal only. It cannot change tiers, infrastructure, approvals, domains, payments, or production state.",
    AI_DATA_RULE,
  ].join("\n");
}

function providerPayload(model: string, request: BuildPlanRequest) {
  const user = JSON.stringify({ task: request.task, input: request.input });
  const payload = anthropicPayload({ model, system: instructions(request), user, schema: buildOutputSchema(request), maxTokens: 8_000 });
  return { ...payload, output_config: { ...payload.output_config, effort: "low" } };
}

function validateProviderResult(value: unknown, request: BuildPlanRequest) {
  const root = record(value);
  const keys = Object.keys(root).sort().join(",");
  if (keys !== "confidence,request_fingerprint,risk_flags,schema_version,strategy") {
    throw new Error("AI provider result has an unexpected top-level shape.");
  }
  if (root.schema_version !== schemaVersion || root.request_fingerprint !== request.request_fingerprint) {
    throw new Error("AI provider result did not preserve the Terium schema and intake fingerprint.");
  }
  if (!Number.isFinite(Number(root.confidence)) || !Array.isArray(root.risk_flags) || !root.strategy) {
    throw new Error("AI provider result is missing required safety fields.");
  }
  return root;
}

async function recordHeartbeat(admin: unknown, status: "healthy" | "degraded" | "error", metadata: JsonRecord, error: string | null) {
  const rpcClient = admin as { rpc: (functionName: string, args: JsonRecord) => PromiseLike<unknown> };
  await rpcClient.rpc("record_worker_heartbeat", {
    target_worker_key: workerName,
    target_execution_target: "ai",
    target_status: status,
    target_metadata: { worker_version: workerVersion, ...metadata },
    target_last_error: error,
  });
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return response({ ok: false, error: "POST required." }, 405);
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(contentLength) && contentLength > 64_000) return response({ ok: false, error: "Request body is too large." }, 413);

  const adapterToken = optionalSecret("NXQ_BUILD_PLAN_AI_ADAPTER_TOKEN");
  const authorization = request.headers.get("Authorization") || "";
  const suppliedToken = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!adapterToken || !suppliedToken || !(await constantTimeEqual(adapterToken, suppliedToken))) {
    return response({ ok: false, error: "Unauthorized." }, 401);
  }

  const admin = createClient(requiredSecret("SUPABASE_URL"), serverKey(), {
    auth: { persistSession: false },
  });

  let selected: ProviderSelection | null;
  try {
    selected = selectProvider();
  } catch (error) {
    const message = error instanceof Error ? error.message : "AI provider router configuration is invalid.";
    await recordHeartbeat(admin, "degraded", { provider_configured: false, provider_call_proven: false, router_error: true }, message);
    return response({ ok: false, configured: false, error: message }, 503);
  }

  if (!selected) {
    if (isNonProductionEnvironment()) {
      let fallbackRequest: BuildPlanRequest;
      try { fallbackRequest = validateRequest(await request.json()); }
      catch (error) {
        const message = error instanceof Error ? error.message : "Invalid build-plan request.";
        await recordHeartbeat(admin, "degraded", { provider_configured: false, provider_route: "staging_fallback", staging_fallback: true }, message);
        return response({ ok: false, error: message }, 400);
      }
      const fallback = stagingFallback(fallbackRequest);
      await recordHeartbeat(admin, "healthy", {
        provider_configured: false,
        provider_call_proven: false,
        provider_route: "staging_fallback",
        staging_fallback: true,
        schema_version: schemaVersion,
      }, null);
      return response(fallback);
    }
    await recordHeartbeat(admin, "degraded", {
      provider_configured: false,
      provider_call_proven: false,
      provider_route: "none",
    }, "AI model provider is not configured.");
    return response({ ok: false, configured: false, error: "AI model provider is not configured." }, 503);
  }

  let body: unknown;
  try {
    const raw = await request.text();
    if (raw.length > 64_000) throw new Error("Request body is too large.");
    body = raw ? JSON.parse(raw) : null;
  } catch (error) {
    return response({ ok: false, error: error instanceof Error ? error.message : "Invalid JSON request." }, 400);
  }

  let parsedRequest: BuildPlanRequest;
  try {
    parsedRequest = validateRequest(body);
  } catch (error) {
    return response({ ok: false, error: error instanceof Error ? error.message : "Invalid Terium build-plan request." }, 400);
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60_000);
    let providerResponse: Response;
    try {
      providerResponse = await fetch(selected.ai.url, { ...aiCall(selected.ai, providerPayload(selected.ai.model, parsedRequest)), signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }

    const providerText = await providerResponse.text();
    if (providerText.length > 256_000) throw new Error("AI provider response exceeded the 256 KB safety limit.");
    if (!providerResponse.ok) throw new Error(`AI provider request failed with HTTP ${providerResponse.status}.`);
    let providerBody: unknown;
    try { providerBody = providerText ? JSON.parse(providerText) : null; }
    catch { throw new Error("AI provider returned invalid JSON."); }
    const outputText = anthropicOutput(aiAnswer(selected.ai, providerBody), "AI provider refused the build-plan request.");
    if (outputText.length > 64_000) throw new Error("AI structured output exceeded the 64 KB safety limit.");
    let structured: unknown;
    try { structured = JSON.parse(outputText); }
    catch { throw new Error("AI provider structured output was not valid JSON."); }
    const result = validateProviderResult(structured, parsedRequest);
    const now = new Date().toISOString();

    await recordHeartbeat(admin, "healthy", {
      provider_configured: true,
      provider_protocol: selected.ai.protocol,
      provider_route: selected.route,
      local_adapter: selected.route === "local_adapter",
      model_configured: true,
      schema_version: schemaVersion,
      task_supported: parsedRequest.task,
      provider_call_proven: selected.route === "external_provider",
      local_adapter_call_proven: selected.route === "local_adapter",
      staging_fallback: false,
      last_request_fingerprint: parsedRequest.request_fingerprint,
      last_success_at: now,
    }, null);

    await admin.from("nxq_provider_connections").update({
      status: "healthy",
      last_checked_at: now,
      last_success_at: now,
      last_error: null,
      updated_at: now,
    }).eq("provider_key", "business_build_plan_ai").eq("scope_type", "global").is("scope_id", null);

    return response(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "AI build-plan runtime failed.";
    await recordHeartbeat(admin, "error", {
      provider_configured: true,
      provider_protocol: selected.ai.protocol,
      provider_route: selected.route,
      local_adapter: selected.route === "local_adapter",
      model_configured: true,
      schema_version: schemaVersion,
      task_supported: "enrich_business_build_plan_v1",
      provider_call_proven: false,
      local_adapter_call_proven: false,
      request_fingerprint: parsedRequest.request_fingerprint,
      failed_at: new Date().toISOString(),
    }, message);
    await admin.from("nxq_provider_connections").update({
      status: "error",
      last_checked_at: new Date().toISOString(),
      last_error: message.slice(0, 500),
      updated_at: new Date().toISOString(),
    }).eq("provider_key", "business_build_plan_ai").eq("scope_type", "global").is("scope_id", null);
    return response({ ok: false, error: message }, 502);
  }
});
