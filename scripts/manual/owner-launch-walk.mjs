// The owner's own launch tools, from a preview request to a live website, against the local copy of the back end (harness/local-stack.mjs) with its pretend GitHub and Netlify.
// Until 2026-12-30 not one of these steps could save. Needs one client with a built website: node scripts/manual/owner-launch-walk.mjs <owner email> <password>
import assert from "node:assert";
import { createClient } from "@supabase/supabase-js";
import { patientFetch } from "../../supabase/functions/_shared/patient-fetch.mjs";
const api = process.env.STACK_URL || "http://127.0.0.1:54321", [, , email = "boss@example.com", password = "walk-password-1"] = process.argv;
const keys = await (await fetch(`${api}/walk/keys`)).json(), owner = createClient(api, keys.open, { auth: { persistSession: false }, global: { fetch: patientFetch() } });
const login = await owner.auth.signInWithPassword({ email, password }); if (login.error) throw login.error;
const sql = async (q) => { const r = await fetch(`${api}/walk/sql`, { method: "POST", body: JSON.stringify({ sql: q }) }); const t = await r.json(); if (!r.ok) throw new Error(t.message); return JSON.parse(t || "null"); };
const call = async (name, body) => { const { data, error } = await owner.functions.invoke(name, { body }); if (error) throw new Error(`${name}: ${await error.context?.text?.() ?? error.message}`); console.log("ok", name); return data; };
const ask = async (name, body) => { const { data, error } = await owner.rpc(name, body); if (error) throw new Error(`${name}: ${error.message}`); console.log("ok", name); return data; };

const [site] = await sql("select json_agg(d order by created_at) from project_deployment_configs d where netlify_site_id is not null") ?? []; assert(site, "make a client with a built website first");
await sql("update nxq_netlify_budget_settings set max_builds_per_cycle = 50 where singleton");
const branch = `try-${Date.now().toString(36)}`, github = `${api}/outside/api.github.com/repos/${site.github_owner}/${site.github_repo}`;
await fetch(`${github}/git/refs`, { method: "POST", body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: (await (await fetch(`${github}/git/ref/heads/main`)).json()).object.sha }) });

assert((await call("verify-deployment-connection", { config_id: site.id })).verified);
const preview = await ask("owner_create_preview_request", { target_deployment_config_id: site.id, target_source_branch: branch, target_requested_commit_sha: null, target_note: "Try" }), P = { request_id: preview.id };
await ask("owner_decide_preview_request", { target_preview_request_id: preview.id, target_decision: "approved_for_preview", target_note: "ok" });
assert((await call("check-preview-deployment-safety", P)).passed); await call("prepare-preview-deployment-execution", P); await call("execute-preview-netlify-build", P);
assert.equal((await call("check-preview-netlify-status", P)).execution_status, "published");
const launch = await ask("owner_create_production_launch_request", { target_preview_request_id: preview.id }), L = { launch_request_id: launch.id };
assert((await call("check-production-launch-audit", L)).passed); await ask("owner_decide_production_launch", { target_launch_request_id: launch.id, target_decision: "approved_for_production", target_note: "Looks good" });
await call("prepare-production-deployment-execution", L); await call("refresh-production-deployment-preparation", L); await call("execute-production-netlify-build", { ...L, confirmation: "START_PRODUCTION_BUILD" });
await call("check-production-netlify-status", L); await call("publish-production-netlify-deploy", { ...L, confirmation: "PUBLISH_PRODUCTION_DEPLOY" });
const kept = await sql(`select row_to_json(x) from (select l.status, d.status as deployment, p.status as preview from production_launch_requests l join project_deployments d on d.id = l.deployment_record_id join preview_deployment_requests p on p.id = l.preview_request_id where l.id = '${launch.id}') x`);
assert.deepEqual(kept, { status: "published", deployment: "published", preview: "published" }); console.log("The whole way works, and every step is saved.");
