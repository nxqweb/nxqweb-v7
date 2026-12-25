// Runs the REAL run-website-maintenance function inside Deno with a pretend database, a pretend GitHub and a pretend website. No network. Started by scripts/test-house-site.mjs.
// It proves what the saved-version check decides and writes, for the company's own site and for a client's site.
import { generateKeyPairSync } from "node:crypto";
const { Deno } = globalThis;
let db;

export const importPKCS8 = async () => "pretend-key";
export class SignJWT {
  setProtectedHeader() { return this; }
  setIssuer() { return this; }
  setIssuedAt() { return this; }
  setExpirationTime() { return this; }
  async sign() { return "pretend-jwt"; }
}

export function createClient() {
  const answer = (table) => {
    if (table === "website_maintenance_plans") return { data: { monitored_url: "https://own.example", status: "active" }, error: null };
    if (table === "project_deployment_configs") return { data: { ...db.config }, error: null };
    if (table === "clients") return db.house === "no column" ? { data: null, error: { message: "column clients.house_account does not exist" } } : { data: { house_account: db.house }, error: null };
    if (table === "automation_audit_log") return { data: db.wentBackTo ? { details: { commit: db.wentBackTo } } : null, error: null };
    return { data: null, error: null };
  };
  return {
    from: (table) => {
      const q = { select: () => q, eq: () => q, not: () => q, order: () => q, limit: () => q, maybeSingle: async () => answer(table), update: (values) => ({ eq: async () => { db.saved.push(values); return { error: null }; } }) };
      return q;
    },
    rpc: async (name, args) => {
      db.calls.push({ name, args });
      return { data: name === "claim_next_website_maintenance_task" ? { id: "task-1", client_id: "client-1", project_id: "project-1", maintenance_plan_id: "plan-1", task_type: "backup_check", input: {} } : {}, error: null };
    },
  };
}

if (import.meta.main) {
  const self = await import(import.meta.resolve("npm:@supabase/supabase-js@2"));
  await self.runScenarios(JSON.parse(Deno.args[0]));
}

export async function runScenarios(scenarios) {
  for (const name of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "NXQ_AUTOMATION_WORKER_TOKEN", "GITHUB_APP_ID", "GITHUB_APP_INSTALLATION_ID"]) Deno.env.set(name, "pretend");
  // Made up on the spot for every run and never used to sign anything.
  Deno.env.set("GITHUB_APP_PRIVATE_KEY", generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }));
  let handler;
  const serve = Deno.serve;
  Deno.serve = (fn) => { handler = fn; };
  await import("../../supabase/functions/run-website-maintenance/index.ts");
  Deno.serve = serve;
  for (const scenario of scenarios) {
    db = { calls: [], saved: [], house: scenario.house, wentBackTo: scenario.wentBackTo, config: { github_owner: "some-company", github_repo: "some-app", production_branch: "release/live", last_deployed_commit: scenario.recorded } };
    const web = [];
    globalThis.fetch = async (input) => {
      const url = String(input);
      web.push(url);
      if (url.endsWith("/access_tokens")) return Response.json({ token: "pretend" });
      if (url.includes("/branches/")) return Response.json({ commit: { sha: scenario.head } });
      if (url.includes("/compare/")) return Response.json({ status: scenario.compare }, { status: scenario.compareStatus || 200 });
      if (url === "https://own.example/version.json") return new Response(scenario.version, { status: 200 });
      throw new Error(`unexpected address ${url}`);
    };
    const res = await handler(new Request("https://worker.example.com", { method: "POST", headers: { "x-nxq-worker-token": "pretend" }, body: "{}" }));
    const names = db.calls.map((call) => call.name);
    console.log(JSON.stringify({ name: scenario.name, body: await res.json(), saved: db.saved, web, completed: names.includes("complete_website_maintenance_task"), failed: names.includes("fail_website_maintenance_task") }));
  }
}
