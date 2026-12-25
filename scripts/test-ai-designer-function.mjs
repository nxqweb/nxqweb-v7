// The design-client-site function really running (Deno, pretend database, pretend AI, no network): who gets in, what is held and settled for each AI call, and that the lock is always let go.
// It is still a draft (docs/drafts/functions), so it is run from a copy next to the shared files, the way it will stand after it is adopted.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { MODELS, STEPS } from "../supabase/functions/_shared/ai-designer.mjs";
import { parseSignedSetupReport, readBusiness } from "../supabase/functions/_shared/client-brief-facts.mjs";
import { stripTypeScriptTypes } from "node:module";
import { SAMPLES } from "./fixtures/ai-designer/samples.mjs";

let failures = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : ` - ${JSON.stringify(detail).slice(0, 700)}`}`); if (!ok) failures += 1; };
const { driving } = SAMPLES; const { facts } = driving;
const base = { client: { business_name: facts.name }, intake: { business_type: facts.type, service_area: facts.area, services: facts.services.join("\n"), goals: facts.goals } };
const designing = { v: 1, step: "designing", words: facts.words, likes: "", questions: [], answers: [], calls: 1 };
const scenarios = [
  { name: "off", off: true, body: { action: "state" } }, { name: "stranger", token: "nope", body: { action: "state" } }, { name: "archived", client: { status: "archived" }, body: { action: "state" } }, { name: "get", method: "GET" }, { name: "junk", raw: "[1]" },
  { name: "no setup yet", intake: null, body: { action: "state" } }, { name: "busy", busy: true, work: designing, body: { action: "design" } },
  { name: "questions", ai: { questions: [{ question: "How far do you drive to pick people up?", hint: "Ten minutes." }] }, body: { action: "describe", words: facts.words } },
  { name: "design", work: designing, ai: driving.designs[0], body: { action: "design" } },
  { name: "about page plan", tier: "growth", client: { product_tier_id: "t1" }, body: { action: "state" } },
  { name: "refusal", work: designing, ai: {}, stop: "refusal", body: { action: "design" } }, { name: "cut off", work: designing, ai: {}, stop: "max_tokens", body: { action: "design" } },
  { name: "line lost", work: designing, ai: "down", body: { action: "design" } }, { name: "turned down", work: designing, ai: 529, body: { action: "design" } },
  { name: "no key", work: designing, noKey: true, body: { action: "design" } }, { name: "used up", work: designing, hold: { allowed: false, reason: "allowance_used" }, body: { action: "design" } }, { name: "held before", work: designing, hold: { allowed: true, repeated: true, status: "settled" }, body: { action: "design" } },
].map((s) => ({ ...base, ...s, client: { ...base.client, ...s.client } }));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-designer-run-")); fs.cpSync("supabase/functions/_shared", path.join(dir, "functions/_shared"), { recursive: true }); fs.cpSync("docs/drafts/functions/design-client-site", path.join(dir, "functions/design-client-site"), { recursive: true });
const harness = path.resolve("scripts/lib/ai-designer-harness.mjs"); const map = path.join(dir, "import-map.json");
fs.writeFileSync(map, JSON.stringify({ imports: { "npm:@supabase/supabase-js@2": `${pathToFileURL(harness).href}?database` } }));
const run = spawnSync(path.resolve("node_modules/.bin", process.platform === "win32" ? "deno.cmd" : "deno"), ["run", "--no-config", "--node-modules-dir=manual", "--no-check", "--allow-env", "--allow-read", `--import-map=${map}`, harness, pathToFileURL(path.join(dir, "functions/design-client-site/index.ts")).href, JSON.stringify(scenarios)], { encoding: "utf8", timeout: 60000 });
fs.rmSync(dir, { recursive: true, force: true });
const results = new Map(run.stdout.split("\n").filter((l) => l.startsWith("{")).map((l) => JSON.parse(l)).map((r) => [r.name, r]));
check("every scenario ran", results.size === scenarios.length, run.stderr.slice(0, 600));
if (results.size === scenarios.length) {
  const get = (name) => results.get(name); const calls = (r, name) => r.calls.filter((c) => c.name === name).map((c) => c.args);
  check("off, no sign-in, archived, not a post, junk: turned away before anything is read or spent", get("off").status === 503 && get("stranger").status === 401 && get("archived").status === 403 && get("get").status === 405 && get("junk").status === 400 && ["off", "stranger", "archived", "get", "junk"].every((n) => get(n).calls.length === 0 && get(n).sent.length === 0));
  check("without a business name, trade and services the page is told to finish the setup first", get("no setup yet").body.reason === "setup_first" && get("no setup yet").calls.length === 0);
  check("a second tab waits and spends nothing", get("busy").body.busy === true && !get("busy").body.ok && get("busy").sent.length === 0);
  check("only the portal's own address may read the answers", [...results.values()].every((r) => r.origin === "https://portal.example.com"));
  const q = get("questions"); check("the questions come from the cheap model at low effort", q.body.step === "questions" && q.sent[0].model === MODELS.small.model && q.sent[0].output_config.effort === "low" && q.sent[0].max_tokens === STEPS.questions.maxTokens);
  const d = get("design"); const [hold] = calls(d, "nxq_ai_hold"); const [settle] = calls(d, "nxq_ai_settle");
  check("a design: the most it can cost is held first, the real cost is settled after", d.body.designs.length === 1 && d.sent[0].model === MODELS.strong.model && hold.target_feature === "site_designer" && hold.target_max_micros > settle.target_actual_micros && settle.target_actual_micros === 3000 * 4 + 2000 * 20 && settle.target_hold_key === hold.target_hold_key, [d.body, hold, settle]);
  const pagesOf = (name) => get(name).body.business.pages.join();
  check("the designer knows which pages the client's plan has", pagesOf("design") === "home,services,contact" && pagesOf("about page plan") === "home,services,about,contact" && d.sent[0].messages[0].content.includes("Pages of this site: home, services, contact"), [pagesOf("design"), pagesOf("about page plan")]);
  check("the request has none of the settings the current models refuse", !["temperature", "top_p", "top_k", "tool_choice", "thinking"].some((k) => k in d.sent[0]) && d.sent[0].messages.length === 1);
  check("a refusal or a cut-off answer is paid at its real cost and shown to nobody", ["refusal", "cut off"].every((n) => get(n).body.designs.length === 0 && get(n).body.again && calls(get(n), "nxq_ai_settle")[0].target_actual_micros === 52000));
  check("a lost line counts as the whole hold, a request that was turned down as nothing", calls(get("line lost"), "nxq_ai_settle")[0].target_actual_micros === calls(get("line lost"), "nxq_ai_hold")[0].target_max_micros && calls(get("turned down"), "nxq_ai_settle")[0].target_actual_micros === null);
  check("no key: nothing is held; allowance used up or held before: the AI is not asked", calls(get("no key"), "nxq_ai_hold").length === 0 && get("no key").body.reason === "switched_off" && get("used up").body.reason === "allowance_used" && ["no key", "used up", "held before"].every((n) => get(n).sent.length === 0));
  const locked = [...results.values()].filter((r) => calls(r, "nxq_site_design_take").length && r.name !== "busy");
  check("the lock is always let go at the end", locked.length === 10 && locked.every((r) => r.calls.at(-1).name === "nxq_site_design_save" && r.calls.at(-1).args.finished === true && r.calls.at(-1).args.new_work === null), locked.map((r) => r.name));
  check("the client's own id is in every key, so two clients never share one", locked.every((r) => calls(r, "nxq_ai_hold").every((h) => h.target_hold_key.startsWith("11111111-") && h.target_hold_key.length <= 120)));
}

// The planner has its own copy of the rules that read the setup report. Both have to give a service the same name, or a finished design would not fit the plan.
const planner = fs.readFileSync("supabase/functions/prepare-build-plan/index.ts", "utf8"); const cut = (start) => { const from = planner.indexOf(start); return planner.slice(from, planner.indexOf("\n}\n", from) + 3); };
const theirs = new Function(`${stripTypeScriptTypes(["function clean(", "function listFromText(", "function parseSignedSetupReport("].map(cut).join(""))}\nreturn { listFromText, parseSignedSetupReport };`)();
const report = "NXQ WEB WEBSITE SETUP REPORT\nIndustry: Tree care\nServices / products:\nTrimming\nStump removal, brush; hauling\nBrand difference / positioning: We show up.\nBrand colour: #2f4a3a\nEmpty: Not provided\nNXQ MORE INFO REQUEST\nIndustry: other";
check("the planner reads a setup report exactly the same way", JSON.stringify([...theirs.parseSignedSetupReport(report)]) === JSON.stringify([...parseSignedSetupReport(report)]) && readBusiness({ business_name: "A", notes: report }, null).services.join() === theirs.listFromText(theirs.parseSignedSetupReport(report).get("Services / products")).join() && planner.includes('realLines(intake.goals) || setupField(setupFields, "Brand difference / positioning")'));

console.log(failures ? `\n${failures} check(s) failed` : "\nAll AI designer function checks passed (pretend database and AI)");
process.exit(failures ? 1 : 0);
