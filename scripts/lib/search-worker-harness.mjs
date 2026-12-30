// Runs the REAL build-business-website, build-business-seo-artifacts, build-business-location-pages and run-website-maintenance functions inside Deno with a pretend database, GitHub, Netlify and website. No network.
// Started by scripts/lib/run-search-worker.mjs, for test-search-ready.mjs and test-town-and-location-pages.mjs. It proves which files the functions write and what they save. It does not prove how GitHub and Netlify really answer.
const siteBranch = "nxq/client-00000000000000000000000000000001-build"; // the shape the database really gives (migration 245)
const { Deno } = globalThis;
let db;

function query(table) {
  const rows = db.tables[table] ||= [];
  const filters = [];
  let act = () => rows.filter((row) => filters.every((test) => test(row)));
  const done = () => (db.absent.includes(table) ? { data: null, error: { code: "PGRST205", message: `Could not find the table public.${table}` } } : db.broken === table ? { data: null, error: { message: `${table} is down` } } : { data: act(), error: null });
  const q = {
    select: () => q, order: () => q, limit: () => q, not: () => q, gte: () => q, lt: () => q,
    eq: (key, value) => { filters.push((row) => row[key] === value); return q; },
    neq: (key, value) => { filters.push((row) => row[key] !== value); return q; },
    is: (key, value) => { filters.push((row) => (row[key] ?? null) === value); return q; },
    in: (key, values) => { filters.push((row) => values.includes(row[key])); return q; },
    update: (values) => { const read = act; act = () => { const hit = read(); hit.forEach((row) => Object.assign(row, values)); return hit; }; return q; },
    insert: (values) => { act = () => { const row = { id: `${table}-${rows.length + 1}`, ...values }; rows.push(row); return [row]; }; return q; },
    upsert: (values, { onConflict }) => {
      const keys = onConflict.split(",");
      act = () => [values].flat().map((value) => { const old = rows.find((row) => keys.every((key) => row[key] === value[key])); if (old) return Object.assign(old, value); const row = { id: `${table}-${rows.length + 1}`, ...value }; rows.push(row); return row; });
      return q;
    },
    single: async () => { const { data, error } = done(); return error ? { data: null, error } : data[0] ? { data: { ...data[0] }, error: null } : { data: null, error: { message: `${table}: no row` } }; },
    maybeSingle: async () => { const { data, error } = done(); return { data: data?.[0] ? { ...data[0] } : null, error }; },
    then: (resolve) => resolve(done()),
  };
  return q;
}

// The client's pictures of this step: { photos: [file, ...], logo: file, background: file }, real picture files from this repository.
const picture = async (file, more) => { const bytes = await Deno.readFile(file); const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)); return { file_id: file, bucket_id: "client-files", storage_path: file, file_size: bytes.length, file_type: file.endsWith(".webp") ? "image/webp" : file.endsWith(".png") ? "image/png" : "image/jpeg", content_sha256: [...hash].map((byte) => byte.toString(16).padStart(2, "0")).join(""), ...more }; };

export function createClient() {
  return {
    storage: { from: () => ({ download: async (file) => ({ data: new Blob([await Deno.readFile(file)]), error: null }) }) },
    from: query,
    rpc: async (name, args) => {
      db.calls.push({ name, args });
      if (name.startsWith("claim_next_")) return { data: db.job, error: null };
      if (name === "get_site_photos_for_build" && db.pictures) return { data: await Promise.all((db.pictures.photos || []).map((file, index) => picture(file, { role: "work", sort_order: index, alt_text: `Roof "${index + 1}" & done` }))), error: null };
      if (name === "get_site_brand_for_build" && db.pictures) return { data: { files: await Promise.all(["logo", "background"].filter((role) => db.pictures[role]).map((role) => picture(db.pictures[role], { role }))), settings: { background_mode: db.pictures.background ? "image" : "none" } }, error: null };
      if (name === "get_site_photos_for_build" || name === "get_site_brand_for_build") return { data: null, error: { code: "PGRST202", message: `Could not find the function public.${name}` } };
      if (name === "create_default_business_lead_form") return { data: "form-1", error: null };
      return { data: true, error: null };
    },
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

const toBase64 = (text) => { let binary = ""; for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte); return btoa(binary); };
const toText = (base64) => new TextDecoder().decode(Uint8Array.from(atob(base64), (char) => char.charCodeAt(0)));

export async function runScenarios(scenarios) {
  const pair = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const key = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey))));
  const env = {
    SUPABASE_URL: "https://db.example.com", SUPABASE_ANON_KEY: "pretend", SUPABASE_SERVICE_ROLE_KEY: "pretend", NXQ_AUTOMATION_WORKER_TOKEN: "pretend-worker", NETLIFY_ACCESS_TOKEN: "pretend", GITHUB_APP_ID: "1", GITHUB_APP_INSTALLATION_ID: "1",
    GITHUB_APP_PRIVATE_KEY: `-----BEGIN PRIVATE KEY-----\n${key}\n-----END PRIVATE KEY-----`, NXQ_AUTOMATION_SOURCE_OWNER: "source", NXQ_AUTOMATION_SOURCE_REPO: "app",
  };
  for (const [name, value] of Object.entries(env)) Deno.env.set(name, value);
  const workers = { build: await load("build-business-website"), seo: await load("build-business-seo-artifacts"), check: await load("run-website-maintenance"), location: await load("build-business-location-pages") };

  for (const scenario of scenarios) {
    const branches = { main: {} };
    const heads = { main: "sha-main" }; // the newest commit of each branch
    const blob = async (text) => { const body = new TextEncoder().encode(text); const all = new Uint8Array([...new TextEncoder().encode(`blob ${body.length}\0`), ...body]); return [...new Uint8Array(await crypto.subtle.digest("SHA-1", all))].map((byte) => byte.toString(16).padStart(2, "0")).join(""); };
    const trees = {};
    const site = { ssl_url: "https://maple-street.netlify.app", custom_domain: null, ...scenario.site };
    const plan = { product_tier_key: "growth", site_options: {}, ...scenario.plan };
    db = { calls: [], commits: 0, broken: "", absent: scenario.words ? [] : ["client_page_words"], tables: {
      clients: [{ id: "client-1", status: "active", business_name: "Maple Street" }],
      projects: [{ id: "project-1", client_id: "client-1", product_family_id: "family-1", build_plan: plan }], product_families: [{ id: "family-1", slug: "business" }],
      project_deployment_configs: [{ id: "config-1", project_id: "project-1", client_id: "client-1", github_owner: "clients", github_repo: "maple", netlify_site_id: "site-1", production_url: site.custom_domain ? `https://${site.custom_domain}` : site.ssl_url, auto_publish_locked: true }],
      owner_approval_requests: [{ id: "a1", client_id: "client-1", request_type: "website_setup_review", status: "accepted" }],
      website_automation_runs: [{ id: "run-1", project_id: "project-1", source_branch: siteBranch, status: "queued" }], website_automation_steps: [{ run_id: "run-1", step_key: "generate_website_draft" }],
      website_analytics_profiles: [{ project_id: "project-1", public_ingest_key: "key", status: "enabled" }],
      website_maintenance_plans: [{ id: "plan-1", project_id: "project-1", status: "active", monitored_url: site.custom_domain ? `https://${site.custom_domain}` : site.ssl_url }],
      client_location_pages: [], client_page_words: scenario.words || [], client_locations: (scenario.locations || []).map((row) => ({ client_id: "client-1", status: "active", ...row })), client_location_services: (scenario.locationServices || []).map((row) => ({ client_id: "client-1", active: true, ...row })), business_seo_issues: [], project_seo_artifacts: [], project_seo_refresh_runs: [],
    } };
    let served = "main";
    let fault = {};
    globalThis.fetch = async (input, init = {}) => {
      const url = new URL(String(input));
      const method = init.method || "GET";
      if (url.host === "api.github.com") {
        if (url.pathname.endsWith("/access_tokens")) return Response.json({ token: "pretend" });
        const branchOf = (name) => branches[name];
        const ref = /\/git\/ref\/heads\/(.+)$/.exec(url.pathname);
        if (ref) { const name = decodeURIComponent(ref[1]); return branchOf(name) ? Response.json({ object: { sha: heads[name] } }) : new Response("{}", { status: 404 }); }
        if (url.pathname.endsWith("/git/refs")) { const { ref: name } = JSON.parse(init.body); branches[name.replace("refs/heads/", "")] = { ...branches.main }; heads[name.replace("refs/heads/", "")] = heads.main; return Response.json({ object: { sha: heads.main } }, { status: 201 }); }
        // GitHub's git data API, as github-pages.mjs uses it: read the list of files, make a new list, save it, move the branch.
        const git = /\/git\/(commits|trees|refs\/heads)(?:\/([^?]+))?$/.exec(url.pathname);
        if (git) {
          const [, kind, name] = git;
          const body = init.body ? JSON.parse(init.body) : null;
          if (kind === "commits" && method === "GET") return Response.json({ tree: { sha: `tree-of-${name}` } });
          if (kind === "trees" && method === "GET") {
            const files = branches[Object.keys(heads).find((branch) => branch !== "main" && `tree-of-${heads[branch]}` === decodeURIComponent(name)) ?? "main"];
            return Response.json({ truncated: Boolean(fault.halfList), tree: await Promise.all(Object.entries(files).map(async ([path, content]) => ({ path, type: "blob", sha: await blob(toText(content)).catch(() => "x") }))) });
          }
          if (kind === "trees") { trees[`tree-${db.commits += 1}`] = body.tree; return Response.json({ sha: `tree-${db.commits}` }, { status: 201 }); }
          if (kind === "commits") { trees[`pages-${body.tree}`] = trees[body.tree]; return Response.json({ sha: `pages-${body.tree}` }, { status: 201 }); }
          const branch = decodeURIComponent(name);
          for (const entry of trees[body.sha] ?? []) { if (entry.sha === null) { if (!branches[branch][entry.path]) return new Response("{}", { status: 422 }); delete branches[branch][entry.path]; } else branches[branch][entry.path] = toBase64(entry.content); }
          heads[branch] = body.sha;
          return Response.json({ object: { sha: body.sha } });
        }
        const file = /^\/repos\/([^/]+)\/[^/]+\/contents\/(.*)$/.exec(url.pathname);
        if (!file) throw new Error(`unexpected GitHub call: ${method} ${url}`);
        if (file[1] === "source") return Response.json({ content: btoa(Array.from(await Deno.readFile(file[2]), (byte) => String.fromCharCode(byte)).join("")) });
        if (method === "PUT") { const body = JSON.parse(init.body); branchOf(body.branch)[file[2]] = body.content; db.commits += 1; heads[body.branch] = `commit-${file[2]}`; return Response.json({ commit: { sha: `commit-${file[2]}` } }); }
        if (method === "DELETE") { db.commits += 1; delete branchOf(JSON.parse(init.body).branch)[file[2]]; return Response.json({}); }
        const files = branchOf(url.searchParams.get("ref"));
        if (file[2] === "") return Response.json(Object.keys(files).filter((name) => !name.includes("/")).map((name) => ({ name, sha: "s", type: "file" })));
        const inside = Object.keys(files).filter((name) => name.startsWith(`${file[2]}/`)).map((name) => name.slice(file[2].length + 1).split("/"));
        if (inside.length) return Response.json([...new Set(inside.map(([name]) => name))].map((name) => ({ name, sha: "s", type: inside.some((parts) => parts[0] === name && parts.length > 1) ? "dir" : "file" })));
        return files[file[2]] ? Response.json({ content: files[file[2]], sha: "s" }) : new Response("{}", { status: 404 });
      }
      if (url.host === "api.netlify.com") {
        if (fault.netlify) return new Response("{}", { status: fault.netlify });
        if (url.pathname.endsWith("/deploys")) return Response.json([{ id: "d1", branch: "main", commit_ref: "commit-seo.schema.json", state: "ready", deploy_ssl_url: "https://main--maple-street.netlify.app" }]);
        return Response.json(url.pathname.endsWith("/builds") ? { id: "b1" } : site);
      }
      // The client's own website, served from the branch.
      const path = `${url.pathname}${url.pathname.endsWith("/") ? "index.html" : ""}`.slice(1);
      if (fault.closed?.includes(url.pathname)) return new Response("", { status: 500 });
      const content = branches[served][path];
      return content ? new Response(fault.replace && path.endsWith(".html") ? toText(content).replaceAll(...fault.replace) : toText(content)) : new Response("<h1>Not found</h1>", { status: 404 });
    };
    const runs = [];
    for (const step of scenario.steps) {
      fault = step.fault || {};
      db.broken = step.broken || "";
      db.pictures = step.pictures;
      if (step.site) { Object.assign(site, step.site); db.tables.project_deployment_configs[0].production_url = `https://${site.custom_domain}`; db.tables.website_maintenance_plans[0].monitored_url = `https://${site.custom_domain}`; }
      if (step.plan) Object.assign(plan, step.plan);
      // Pages another part of the product put on the site map, such as /shop and /book.
      if (step.alsoListed) branches.main["sitemap.xml"] = toBase64(toText(branches.main["sitemap.xml"]).replace("</urlset>", `${step.alsoListed.map((page) => `<url><loc>${site.ssl_url}${page}</loc></url>`).join("")}</urlset>`));
      for (const [table, rows] of Object.entries(step.tables || {})) db.tables[table] = rows.map((row) => ({ client_id: "client-1", status: "active", active: true, ...row }));
      if (step.ignore) db.tables.business_seo_issues.find((row) => row.issue_key === step.ignore).status = "ignored";
      const ids = { id: "job-12345678", lock_token: "lock", client_id: "client-1", project_id: "project-1" };
      db.job = { build: { ...ids, job_type: "website_prepare_safe_branch" }, check: { ...ids, maintenance_plan_id: "plan-1", task_type: "seo_check", input: {} } }[step.run] ?? { ...ids, job_type: step.run, payload: { seo_refresh_run_id: db.tables.project_seo_refresh_runs[0]?.id } };
      if (step.run === "website_project_seo_production_check") db.tables.project_seo_refresh_runs[0].production_commit_sha = "commit-seo.schema.json";
      const commits = db.commits;
      db.calls = [];
      const res = await workers[{ build: "build", check: "check", website_location_seo_refresh: "location" }[step.run] ?? "seo"](new Request("https://worker.example.com", { method: "POST", headers: { "x-nxq-worker-token": "pretend-worker" }, body: "{}" }));
      const body = await res.json();
      if (step.run === "build" && res.ok) { branches.main = { ...branches[siteBranch] }; heads.main = `live-${db.commits}`; }
      if (step.publish && res.ok) { const refreshed = Object.keys(branches).find((name) => name.startsWith("safe/seo-")); branches.main = { ...branches[refreshed] }; heads.main = `live-${db.commits}`; delete branches[refreshed]; delete heads[refreshed]; }
      const branch = step.publish ? "main" : step.run === "website_project_seo_refresh" ? Object.keys(branches).find((name) => name.startsWith("safe/seo-")) : siteBranch;
      const files = Object.fromEntries(Object.entries(branches[branch] || {}).filter(([name]) => /^(?:[a-z]+\.(?:html|xml|txt)|site\.config\.js|(?:service|town|locations)\/.+|seo\.schema\.json)$/.test(name)).map(([name, content]) => [name, toText(content)]));
      runs.push(structuredClone({ status: res.status, body, files, names: Object.keys(branches[branch] || {}), commits: db.commits - commits, queued: db.calls.filter((call) => call.name === "enqueue_automation_job").map((call) => call.args.target_job_type), rows: db.tables.client_location_pages, issues: db.tables.business_seo_issues, artifacts: db.tables.project_seo_artifacts, config: db.tables.project_deployment_configs[0], step: db.tables.website_automation_steps[0].output }));
      served = "main";
    }
    console.log(JSON.stringify({ name: scenario.name, runs }));
  }
}
