// Runs the REAL reconcile-domain function inside Deno with a pretend database and a pretend Netlify. No network. Started by scripts/test-client-domains.mjs.
// It proves what the function decides and writes. It does not prove how Netlify really answers; that needs one real domain.
const { Deno } = globalThis;
let db;

function query(table) {
  const rows = db.tables[table] ||= [];
  const filters = [];
  let act = () => rows.filter((row) => filters.every((test) => test(row)));
  const q = {
    select: () => q, order: () => q, limit: () => q,
    eq: (key, value) => { filters.push((row) => row[key] === value); return q; },
    update: (values) => { const read = act; act = () => { const hit = read(); hit.forEach((row) => Object.assign(row, values)); return hit; }; return q; },
    insert: (values) => { act = () => { rows.push(values); return [values]; }; return q; },
    single: async () => { const [row] = act(); return row ? { data: { ...row }, error: null } : { data: null, error: { message: `${table}: no row` } }; },
    maybeSingle: async () => { const [row] = act(); return { data: row ? { ...row } : null, error: null }; },
    then: (resolve) => resolve({ data: act(), error: null }),
  };
  return q;
}

export function createClient() {
  return {
    from: query,
    rpc: async (name, args) => {
      db.calls.push({ name, args });
      if (name === "claim_next_external_automation_job_v2") return { data: { id: "job-1", lock_token: "lock-1", client_id: "client-1", project_id: "project-1", payload: { domain_id: db.look } }, error: null };
      if (name === "enqueue_automation_job" && db.queueIsDown) return { data: null, error: { message: "queue is down" } };
      return { data: { ok: true }, error: null };
    },
  };
}

if (import.meta.main) {
  const self = await import(import.meta.resolve("npm:@supabase/supabase-js@2"));
  await self.runScenarios(JSON.parse(Deno.args[0]));
}

export async function runScenarios(scenarios) {
  for (const [key, value] of Object.entries({ SUPABASE_URL: "https://db.example.com", SUPABASE_ANON_KEY: "pretend", SUPABASE_SERVICE_ROLE_KEY: "pretend", NXQ_AUTOMATION_WORKER_TOKEN: "pretend-worker", NETLIFY_ACCESS_TOKEN: "pretend-netlify" })) Deno.env.set(key, value);
  let handler;
  const serve = Deno.serve;
  Deno.serve = (fn) => { handler = fn; };
  await import("../../supabase/functions/reconcile-domain/index.ts");
  Deno.serve = serve;
  for (const scenario of scenarios) {
    const site = { name: "maple-street", custom_domain: null, ...scenario.site };
    db = { calls: [], tables: {
      clients: [{ id: "client-1", status: "active" }],
      owner_approval_requests: [{ id: "a1", client_id: "client-1", request_type: "website_setup_review", status: "accepted" }],
      client_domains: [{ id: "domain-1", client_id: "client-1", domain_name: "maplestreet.com", status: "waiting_dns", automation_enabled: true, automation_state: "queued", dns_status: "unknown", ssl_status: "unknown", dns_instructions: null, ...scenario.domain },
        ...(scenario.others || []).map((other, index) => ({ id: `domain-${index + 2}`, client_id: "client-1", status: "waiting_dns", automation_enabled: true, automation_state: "queued", dns_status: "unknown", ssl_status: "unknown", dns_instructions: null, ...other }))],
      project_deployment_configs: scenario.noSite ? [] : [{ project_id: "project-1", client_id: "client-1", netlify_site_id: "site-1", production_url: scenario.url }],
      website_maintenance_plans: [{ project_id: "project-1", client_id: "client-1", monitored_url: scenario.url }], notification_deliveries: [],
    } };
    const runs = [];
    for (const step of scenario.steps || [{}]) {
      const web = [];
      db.look = step.look || "domain-1"; db.queueIsDown = step.queueIsDown;
      globalThis.fetch = async (url, init = {}) => {
        const method = init.method || "GET";
        web.push(`${method} ${url}`);
        if (String(url).startsWith("https://dns.google/")) return step.lookup ? new Response("", { status: step.lookup }) : Response.json({ Status: 0, Answer: step.points === false ? [] : [{ type: 5, data: `${step.points || "maple-street.netlify.app"}.` }] });
        if (String(url).endsWith("/ssl")) return new Response("{}", { status: step.ssl || 200 });
        if (String(url).startsWith("https://api.netlify.com/")) { if (method === "PATCH") site.custom_domain = JSON.parse(init.body).custom_domain; return Response.json(site); }
        if (step.opens === "error") throw new TypeError("no such host");
        return new Response("", { status: 200, headers: step.opens === false ? { server: "parking" } : { "x-nf-request-id": "1" } });
      };
      const from = db.calls.length;
      const res = await handler(new Request("https://worker.example.com", { method: "POST", headers: { "x-nxq-worker-token": "pretend-worker" }, body: "{}" }));
      const calls = db.calls.slice(from);
      const names = calls.map((call) => call.name);
      const row = { ...db.tables.client_domains[0], url: db.tables.project_deployment_configs[0]?.production_url, watched: db.tables.website_maintenance_plans[0].monitored_url };
      runs.push({ status: res.status, body: await res.json(), web, row, attached: site.custom_domain, all: db.tables.client_domains.map((d) => `${d.domain_name} ${d.automation_state} ${d.status} ${d.automation_enabled}`), refresh: calls.filter((call) => call.name === "enqueue_automation_job").map((call) => call.args), nextMinutes: row.next_check_at ? Math.round((new Date(row.next_check_at) - Date.now()) / 60000) : null, completed: names.includes("complete_external_automation_job_v2"), failed: names.includes("fail_external_automation_job_v2"), notices: db.tables.notification_deliveries.map((n) => n.template_key), words: db.tables.notification_deliveries.at(-1)?.body });
    }
    console.log(JSON.stringify({ name: scenario.name, runs }));
  }
}
