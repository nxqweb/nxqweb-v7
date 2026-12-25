// Runs the REAL prepare-build-plan and generate-business-build-plan functions against each other, inside Deno, with a pretend database and no network.
// Started by scripts/test-build-plan-worker-run.mjs (the import map swaps the Supabase client for createClient below). Prints one JSON line per scenario.
// It proves how the two functions talk to each other. It does not prove the database functions behind the rpc calls (the local full-schema tests do that).

const { Deno } = globalThis;
let db;

const DEFAULT_INTAKE = {
  id: "intake-1", business_name: "Test Tree Care", business_type: "Tree service", service_area: "Chico, California",
  services: "Tree trimming\nStump removal\nBrush clearing", goals: "Help local homeowners see the services and ask for a visit.",
  desired_style: "Green and simple", contact_name: "Test Person", contact_email: "person@example.test", contact_phone: "555-0100",
};

function freshDb(scenario) {
  return {
    calls: [], adapterStatuses: [], adapterBodies: [],
    tables: {
      clients: [{ id: "client-1", business_name: "Test Tree Care", status: "approved", business_type: "Tree service", service_area: "", notes: "", product_family_id: "family-1", product_tier_id: "tier-1", ...scenario.client }],
      client_intakes: [{ client_id: "client-1", ...DEFAULT_INTAKE, ...scenario.intake }],
      owner_approval_requests: [{ id: "approval-1", client_id: "client-1", request_type: "website_setup_review", status: "accepted" }],
      projects: [{ id: "project-1", client_id: "client-1", build_plan: null }],
      product_families: [{ id: "family-1", slug: "business" }],
      product_family_tiers: [{ id: "tier-1", tier_key: scenario.tier || "starter" }],
      ai_desk_build_plans: [], nxq_provider_connections: [], automation_jobs: [], client_onboarding: [], nxq_site_designs: scenario.design ? [{ client_id: "client-1", work: scenario.design }] : [],
    },
    corePages: scenario.corePages || 3,
  };
}

function query(table) {
  const rows = db.tables[table] ||= [];
  const filters = [];
  let act = () => rows.filter((row) => filters.every((test) => test(row)));
  const q = {
    select: () => q, order: () => q, limit: () => q,
    eq: (key, value) => { filters.push((row) => row[key] === value); return q; },
    in: (key, values) => { filters.push((row) => values.includes(row[key])); return q; },
    is: (key, value) => { filters.push((row) => (row[key] ?? null) === value); return q; },
    update: (values) => { const read = act; act = () => { const hit = read(); hit.forEach((row) => Object.assign(row, values)); return hit; }; return q; },
    insert: (values) => { act = () => { const row = { id: `${table}-${rows.length + 1}`, result: null, ...values }; rows.push(row); return [row]; }; return q; },
    single: async () => { const [row] = act(); return row ? { data: row, error: null } : { data: null, error: { message: `${table}: no row` } }; },
    maybeSingle: async () => ({ data: act()[0] ?? null, error: null }),
    then: (resolve) => resolve({ data: act(), error: null }),
  };
  return q;
}

export function createClient() {
  return {
    from: query,
    rpc: async (name, args) => {
      db.calls.push({ name, args });
      if (name === "claim_next_external_automation_job_v2") return { data: { id: "job-1", lock_token: "lock-1", client_id: "client-1", project_id: "project-1" }, error: null };
      if (name === "client_feature_access") return { data: { allowed: true, limits: { core_pages: db.corePages } }, error: null };
      return { data: { ok: true }, error: null };
    },
    auth: { getUser: async () => ({ data: { user: null } }) },
  };
}

// The import map sends the functions here for createClient, so this file is loaded twice; only the copy Deno started runs the scenarios.
if (import.meta.main) {
  const self = await import(import.meta.resolve("npm:@supabase/supabase-js@2"));
  await self.runScenarios(JSON.parse(Deno.args[0]));
}

async function load(name) {
  let handler;
  const serve = Deno.serve;
  Deno.serve = (fn) => { handler = fn; };
  await import(`../../supabase/functions/${name}/index.ts`);
  Deno.serve = serve;
  return handler;
}

export async function runScenarios(scenarios) {
  const adapterUrl = "https://adapter.example.com/build-plan";
  const aiUrl = "https://ai.example.com/v1/messages";
  const worker = await load("prepare-build-plan");
  const adapter = await load("generate-business-build-plan");
  for (const scenario of scenarios) {
    db = freshDb(scenario);
    const env = {
      SUPABASE_URL: "https://db.example.com", SUPABASE_ANON_KEY: "pretend", SUPABASE_SERVICE_ROLE_KEY: "pretend", NXQ_AUTOMATION_WORKER_TOKEN: "pretend-worker",
      NXQ_BUILD_PLAN_AI_ADAPTER_URL: scenario.noAdapter ? "" : adapterUrl, NXQ_BUILD_PLAN_AI_ADAPTER_TOKEN: scenario.noAdapter ? "" : "pretend-adapter",
      NXQ_RUNTIME_ENVIRONMENT: scenario.environment || "production",
      NXQ_AI_MODEL_PROVIDER_URL: scenario.aiStatus ? aiUrl : "", NXQ_AI_MODEL_PROVIDER_TOKEN: scenario.aiStatus ? "pretend-ai" : "",
      NXQ_AI_MODEL_PROVIDER_MODEL: scenario.aiStatus ? "pretend-model" : "", NXQ_AI_MODEL_PROVIDER_PROTOCOL: "anthropic_messages",
    };
    for (const [key, value] of Object.entries(env)) Deno.env.set(key, value);
    globalThis.fetch = async (url, init) => {
      if (String(url) === aiUrl) return new Response("{}", { status: scenario.aiStatus });
      if (String(url) !== adapterUrl) throw new Error(`unexpected network call: ${url}`);
      const res = await adapter(new Request(url, init));
      const body = await res.clone().text();
      db.adapterStatuses.push(res.status);
      db.adapterBodies.push(body);
      return res;
    };
    const runs = [];
    const run = async () => {
      const from = db.calls.length;
      const res = await worker(new Request("https://worker.example.com", { method: "POST", headers: { "x-nxq-worker-token": "pretend-worker" } }));
      const names = db.calls.slice(from).map((call) => call.name);
      runs.push({
        status: res.status, body: await res.json(),
        completed: names.includes("complete_external_automation_job_v2"), failed: names.includes("fail_external_automation_job_v2"), deferred: names.includes("defer_external_automation_job_v2"),
      });
    };
    await run();
    if (scenario.answer) {
      // The owner pastes an answer in the AI Desk: the staging stand-in plan, written for the exact task the worker recorded.
      const { stagingFallback } = await import("../../supabase/functions/_shared/build-plan-staging-fallback.ts");
      const waiting = db.tables.ai_desk_build_plans.find((row) => row.status === "waiting");
      if (waiting) Object.assign(waiting, { status: "saved", result: stagingFallback(waiting.request) });
      await run();
    }
    console.log(JSON.stringify({
      name: scenario.name, runs, adapterStatuses: db.adapterStatuses, adapterErrors: db.adapterBodies.map((body) => JSON.parse(body).error ?? null),
      desk: db.tables.ai_desk_build_plans.map((row) => ({ status: row.status, request: row.request })), plan: db.tables.projects[0].build_plan,
    }));
  }
}
