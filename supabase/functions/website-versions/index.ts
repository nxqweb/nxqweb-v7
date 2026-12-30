// The owner's "Go back to this version" button on /owner/production-status. Owner only, with the second login step when one is set up.
// { project_id } lists the versions of that website. { project_id, deploy_id, confirmation: "GO_BACK" } puts one of them back online. It never builds anything.
import { createClient } from "../_shared/database-client.ts";
import { withTwoStep } from "../_shared/two-step.ts";
import { goBack, readVersions, WENT_BACK } from "../_shared/website-versions.mjs";
import { serverKeyIfSet } from "../_shared/database-keys.ts";

type Version = { id: string; commit: string | null };
type Went = { problem?: string; version?: Version; from?: Version | null; sure?: boolean };

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

async function netlify(path: string, method: string) {
  const res = await fetch(`https://api.netlify.com/api/v1${path}`, {
    method, signal: AbortSignal.timeout(20_000),
    headers: { Authorization: `Bearer ${Deno.env.get("NXQ_NETLIFY_VERIFY_TOKEN")}`, "Content-Type": "application/json" },
    ...(method === "POST" ? { body: "{}" } : {}),
  }).catch(() => null);
  return res ? { ok: res.ok, status: res.status, body: await res.json().catch(() => null) } : { ok: false, status: 0, body: null };
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (request.method !== "POST") return answer({ error: "Method not allowed." }, 405);
  const url = Deno.env.get("SUPABASE_URL"); const serviceKey = serverKeyIfSet();
  if (!url || !serviceKey || !Deno.env.get("NXQ_NETLIFY_VERIFY_TOKEN")) return answer({ error: "This is not set up on the server yet." }, 503);
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const token = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return answer({ error: "Please log in." }, 401);
  const who = await withTwoStep(request, admin.auth.getUser(token));
  if (who.error || !who.data.user) return answer({ error: "Please log in again." }, 401);
  const owner = await admin.from("owner_users").select("auth_user_id").eq("auth_user_id", who.data.user.id).maybeSingle();
  if (owner.error || !owner.data) return answer({ error: "Owner access required." }, 403);

  const asked = await request.json().catch(() => null) as { project_id?: string; deploy_id?: string; confirmation?: string } | null;
  if (!asked?.project_id) return answer({ error: "Pick a website first." }, 400);
  const config = await admin.from("project_deployment_configs").select("id,project_id,client_id,netlify_site_id,production_url,last_deployment_status").eq("project_id", asked.project_id).maybeSingle();
  if (config.error) return answer({ error: "The website could not be read. Nothing was changed." }, 500);
  if (!config.data?.netlify_site_id) return answer({ error: "This website is not connected to Netlify." }, 409);

  if (!asked.deploy_id) {
    const list = await readVersions(netlify, config.data.netlify_site_id) as { problem?: string; versions?: Version[] };
    return list.problem ? answer({ error: list.problem }, 502) : answer({ versions: list.versions });
  }
  if (asked.confirmation !== "GO_BACK") return answer({ error: "Confirm it first." }, 400);
  if (config.data.last_deployment_status === "building") return answer({ error: "An update of this website is going online right now. Try again when it is done." }, 409);

  const done = await goBack(netlify, config.data.netlify_site_id, asked.deploy_id) as Went;
  if (!done.version) return answer({ error: done.problem }, 409);
  // The record follows what visitors see now. Otherwise the watch over the live page would take the older version for a break-in.
  const noted = [
    await admin.from("automation_audit_log").insert({ client_id: config.data.client_id, project_id: config.data.project_id, event_type: WENT_BACK, actor_type: "owner", details: { deploy_id: done.version.id, commit: done.version.commit, from_deploy_id: done.from?.id ?? null, from_commit: done.from?.commit ?? null } }),
    ...(done.version.commit ? [await admin.from("project_deployment_configs").update({ last_deployed_commit: done.version.commit, last_deployment_status: "published" }).eq("id", config.data.id)] : []),
  ];
  return answer({ version: done.version, sure: done.sure, noted: noted.every((step) => !step.error), address: config.data.production_url });
});
