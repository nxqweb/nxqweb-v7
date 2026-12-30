// Runs the REAL answer-site-question function inside Deno with a pretend database and a pretend AI, no network. Started by scripts/test-site-assistant-ai.mjs
// (the import map swaps the Supabase client for createClient below). Prints one JSON line per scenario.
// It proves the order of the checks and what leaves for the AI. The database functions behind the rpc calls are proven by the local full-schema tests (drafts 54 and 56).

const { Deno } = globalThis;
let db;
const AI_URL = "https://api.anthropic.com/v1/messages";
const OWN_URL = "https://ai.example.com/v1/chat/completions"; // an AI of our own
const SITE = "https://one.example.test";

function freshDb(scenario) {
  return { calls: [], sent: [], used: new Map(), start: Date.now(), scenario };
}

function answer(name, args) {
  const { scenario } = db;
  if (scenario.broken === name) return { data: null, error: { message: "pretend database error" } };
  if (name === "nxq_reserve_ingress_capacity") {
    const key = [args.target_scope_key, args.target_operation_key, args.target_identity_hash, Math.floor((Date.now() - db.start) / 1000 / args.target_window_seconds)].join("|");
    const now = (db.used.get(key) ?? 0) + args.target_units;
    if (now > args.target_limit_units) return { data: { allowed: false }, error: null };
    db.used.set(key, now);
    return { data: { allowed: true }, error: null };
  }
  if (name === "client_feature_access") return { data: { allowed: true }, error: null };
  if (name === "site_assistant_lookup") return { data: { client_id: "client-1", greeting: "Hi! Ask away.", fallback_text: "Not sure, please use the form.", entries: scenario.entries }, error: null };
  if (name === "site_assistant_ai_on") return { data: scenario.clientOff !== true, error: null };
  if (name === "site_assistant_ai_context") return { data: scenario.clientOff ? null : { ...scenario.site, ...(scenario.wrongClient ? { client_id: "client-2" } : {}) }, error: null };
  if (name === "nxq_ai_hold") return { data: scenario.hold ?? { allowed: true, repeated: false, status: "held" }, error: null };
  return { data: { ok: true }, error: null };
}

export function createClient() {
  return {
    from: () => {
      const q = { select: () => q, eq: () => q, single: async () => ({ data: { id: "form-1", client_id: "client-1", status: "active", allowed_origins: [SITE] }, error: null }) };
      return q;
    },
    rpc: async (name, args) => { db.calls.push({ name, args }); return answer(name, args); },
  };
}

// The import map sends the function here for createClient, so this file is loaded twice; only the copy Deno started runs the scenarios.
if (import.meta.main) {
  const self = await import(import.meta.resolve("npm:@supabase/supabase-js@2"));
  await self.runScenarios(JSON.parse(Deno.readTextFileSync(Deno.args[0])));
}

export async function runScenarios(scenarios) {
  let handler;
  const serve = Deno.serve;
  Deno.serve = (fn) => { handler = fn; };
  await import("../../supabase/functions/answer-site-question/index.ts");
  Deno.serve = serve;
  const realNow = Date.now;
  let ahead = 0;
  Date.now = () => realNow() + ahead;
  const logged = [];
  console.error = (...parts) => { logged.push(parts.join(" ")); };

  globalThis.fetch = async (url, init) => {
    const own = String(url) === OWN_URL;
    if (!own && String(url) !== AI_URL) throw new Error(`unexpected network call: ${url}`);
    db.sent.push(JSON.parse(init.body));
    const { ai } = db.scenario;
    if (ai.breaks) throw new Error("connection lost");
    if (ai.status) return new Response("{}", { status: ai.status });
    const text = typeof ai.output === "string" ? ai.output : JSON.stringify(ai.output);
    if (own) return Response.json({ choices: [{ finish_reason: "stop", message: { content: text } }], usage: { prompt_tokens: 1000, completion_tokens: 100 } });
    return Response.json({ type: "message", role: "assistant", stop_reason: ai.stop ?? "end_turn", content: [{ type: "text", text }], usage: ai.usage === undefined ? { input_tokens: 1000, output_tokens: 100 } : ai.usage });
  };

  for (const scenario of scenarios) {
    ahead = 0;
    db = freshDb(scenario);
    logged.length = 0;
    const env = {
      SUPABASE_URL: "https://db.example.com", SUPABASE_SERVICE_ROLE_KEY: "pretend", NXQ_LEAD_FINGERPRINT_SALT: "pretend-salt",
      SITE_ASSISTANT_AI_ENABLED: "true", SITE_ASSISTANT_AI_MODEL: "", NXQ_AI_MODEL_PROVIDER_URL: "", NXQ_AI_MODEL_PROVIDER_TOKEN: "pretend-ai", NXQ_AI_MODEL_PROVIDER_MODEL: "", ...scenario.env,
    };
    for (const [key, value] of Object.entries(env)) Deno.env.set(key, value);
    const post = async (body, address = "203.0.113.7") => {
      const res = await handler(new Request("https://fn.example.com", { method: "POST", headers: { origin: SITE, "content-type": "application/json", "cf-connecting-ip": address }, body: JSON.stringify({ form_key: "form-key", ...body }) }));
      return { status: res.status, ...await res.json() };
    };
    const opened = await post({ action: "config" }, scenario.openedFrom);
    ahead += scenario.waitMs ?? 5000;
    const replies = [];
    for (const step of scenario.steps) {
      ahead += step.waitMs ?? 0;
      const from = db.calls.length;
      const sentFrom = db.sent.length;
      const pass = step.pass === undefined ? opened.pass : step.pass;
      const reply = await post({ question: step.question, earlier: step.earlier, ...(pass ? { pass } : {}) }, step.address);
      replies.push({ reply, calls: db.calls.slice(from), sent: db.sent.slice(sentFrom) });
    }
    console.log(JSON.stringify({ name: scenario.name, opened, replies, logged: [...logged] }));
  }
}
