// The design-client-site function really running (Deno, pretend database, pretend AI, no network): who gets in, what is held and settled for each AI call, and that the lock is always let go.
// It is still a draft (docs/drafts/functions), so it is run from a copy next to the shared files, the way it will stand after it is adopted.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { MODELS, STEPS } from "../supabase/functions/_shared/ai-prices.mjs";
import { parseSignedSetupReport, readBusiness } from "../supabase/functions/_shared/client-brief-facts.mjs";
import { stripTypeScriptTypes } from "node:module";
import { drivingFacts as facts, drivingIdeas, handover } from "./lib/drawn-sample.mjs";
import { LIMITS } from "../supabase/functions/_shared/design-parts.mjs";

let failures = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : ` - ${JSON.stringify(detail).slice(0, 700)}`}`); if (!ok) failures += 1; };
const base = { client: { business_name: facts.name }, intake: { business_type: facts.type, service_area: facts.area, services: facts.services.join("\n"), goals: facts.goals } };
const thinking = { v: 2, step: "ideas", words: facts.words, likes: "", questions: [], answers: [], calls: 1 }; const choosing = { ...thinking, step: "choose", ideas: drivingIdeas.ideas, calls: 2 };
const drawing = { ...choosing, step: "drawing", picked: 0, draws: 1, room: { session: "sesn_123456", files: ["file_up_1"], spent: 0 }, job: { kind: "first", hold: "draw-1-0", name: "lock-1:draw-1-0", cap: LIMITS.draw_cents, before: 0, since: Date.now(), fixes: 0, reviewed: false, seen: "", empty: 0, have: false } };
const scenarios = [
  { name: "off", off: true, body: { action: "state" } }, { name: "stranger", token: "nope", body: { action: "state" } }, { name: "archived", client: { status: "archived" }, body: { action: "state" } }, { name: "get", method: "GET" }, { name: "junk", raw: "[1]" },
  { name: "no setup yet", intake: null, body: { action: "state" } }, { name: "busy", busy: true, work: thinking, body: { action: "ideas" } },
  { name: "questions", ai: { questions: [{ question: "How far do you drive to pick people up?", hint: "Ten minutes." }] }, body: { action: "describe", words: facts.words } },
  { name: "ideas", work: thinking, ai: drivingIdeas, body: { action: "ideas" } }, { name: "about page plan", tier: "growth", client: { product_tier_id: "t1" }, body: { action: "state" } },
  { name: "refusal", work: thinking, ai: {}, stop: "refusal", body: { action: "ideas" } }, { name: "cut off", work: thinking, ai: {}, stop: "max_tokens", body: { action: "ideas" } },
  { name: "line lost", work: thinking, ai: "down", body: { action: "ideas" } }, { name: "turned down", work: thinking, ai: 529, body: { action: "ideas" } },
  { name: "no key", work: thinking, noKey: true, body: { action: "ideas" } }, { name: "own ai", work: thinking, ownAi: true, body: { action: "ideas" } }, { name: "own ai to draw", work: choosing, ownAi: true, body: { action: "choose", index: 0 } }, { name: "no key to draw", work: choosing, noKey: true, body: { action: "choose", index: 0 } }, { name: "used up", work: thinking, hold: { allowed: false, reason: "allowance_used" }, body: { action: "ideas" } }, { name: "held before", work: thinking, hold: { allowed: true, repeated: true }, body: { action: "ideas" } },
  { name: "choose", work: choosing, body: { action: "choose", index: 0 } }, { name: "choose, used up", work: choosing, hold: { allowed: false, reason: "allowance_used" }, body: { action: "choose", index: 0 } }, { name: "choose, held before", work: choosing, hold: { allowed: true, repeated: true }, body: { action: "choose", index: 0 } },
  { name: "still drawing", work: drawing, status: "running", body: { action: "look" } }, { name: "drawn", work: drawing, handed: handover(), ai: { first_look: "A car on a lot.", problems: [] }, body: { action: "look" } }, { name: "room away", work: drawing, room: "down", body: { action: "look" } },
].map((s) => ({ ...base, ...s, client: { ...base.client, ...s.client } }));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-designer-run-")); fs.cpSync("supabase/functions/_shared", path.join(dir, "functions/_shared"), { recursive: true }); fs.cpSync("docs/drafts/functions/design-client-site", path.join(dir, "functions/design-client-site"), { recursive: true });
const harness = path.resolve("scripts/lib/ai-designer-harness.mjs"); const map = path.join(dir, "import-map.json");
fs.writeFileSync(map, JSON.stringify({ imports: { "npm:@supabase/supabase-js@2": `${pathToFileURL(harness).href}?database` } }));
const list = path.join(dir, "scenarios.json"); fs.writeFileSync(list, JSON.stringify(scenarios));
const run = spawnSync(path.resolve("node_modules/.bin", process.platform === "win32" ? "deno.cmd" : "deno"), ["run", "--no-config", "--node-modules-dir=manual", "--no-check", "--allow-env", "--allow-read", `--import-map=${map}`, harness, pathToFileURL(path.join(dir, "functions/design-client-site/index.ts")).href, list], { encoding: "utf8", timeout: 60000 });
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
  const d = get("ideas"); const [hold] = calls(d, "nxq_ai_hold"); const [settle] = calls(d, "nxq_ai_settle");
  check("the ideas: the most they can cost is held first, the real cost is settled after", d.body.ideas.length === 3 && d.sent[0].model === MODELS.strong.model && hold.target_feature === "site_designer" && hold.target_max_micros > settle.target_actual_micros && settle.target_actual_micros === 3000 * 4 + 2000 * 20 && settle.target_hold_key === hold.target_hold_key, [d.body, hold, settle]);
  check("the designer knows which pages the client's plan has", get("ideas").body.business.name === facts.name && d.sent[0].messages[0].content.includes("One lesson"), d.sent[0].messages[0].content.slice(0, 400));
  check("the request has none of the settings the current models refuse", !["temperature", "top_p", "top_k", "tool_choice", "thinking"].some((k) => k in d.sent[0]) && d.sent[0].messages.length === 1);
  check("a refusal or a cut-off answer is paid at its real cost and shown to nobody", ["refusal", "cut off"].every((n) => get(n).body.ideas.length === 0 && get(n).body.again && calls(get(n), "nxq_ai_settle")[0].target_actual_micros === 52000));
  check("a lost line counts as the whole hold, a request that was turned down as nothing", calls(get("line lost"), "nxq_ai_settle")[0].target_actual_micros === calls(get("line lost"), "nxq_ai_hold")[0].target_max_micros && calls(get("turned down"), "nxq_ai_settle")[0].target_actual_micros === null);
  check("no key, or an AI of our own: nothing is held and nothing is sent; allowance used up or held before: the AI is not asked", ["no key", "no key to draw", "own ai", "own ai to draw"].every((n) => calls(get(n), "nxq_ai_hold").length === 0 && get(n).body.reason === "switched_off") && get("used up").body.reason === "allowance_used" && ["no key", "no key to draw", "own ai", "own ai to draw", "used up", "held before", "choose, used up", "choose, held before"].every((n) => get(n).sent.length === 0));
  const c = get("choose"); const start = c.sent.find((r) => r.room === "POST /sessions"); const [big] = calls(c, "nxq_ai_hold");
  check("picking an idea holds the money, then opens one room with a lower hard stop", c.body.step === "drawing" && big.target_max_micros === (LIMITS.draw_cents + LIMITS.spare_cents) * 10_000 && start.body.budget.max_list_cost.amount === String(LIMITS.draw_cents) && c.sent.filter((r) => r.room === "POST /sessions").length === 1 && calls(c, "nxq_ai_settle").length === 0, [c.body, big]);
  check("what goes to the other side does not say which client it is", !JSON.stringify(start.body.metadata).includes("11111111") && !start.body.title.includes(facts.name) && c.calls.findIndex((x) => x.name === "nxq_ai_hold") < c.calls.findIndex((x) => x.name === "nxq_site_design_save" && x.args.new_work?.step === "drawing"));
  check("while it is drawing a look only looks", get("still drawing").body.working && get("still drawing").sent.length === 1 && calls(get("still drawing"), "nxq_ai_settle").length === 0);
  const f = get("drawn"); const review = f.sent.find((r) => r.model); const paid = calls(f, "nxq_ai_settle").find((x) => x.target_hold_key.endsWith("draw-1-0"));
  check("a finished drawing: checked, looked at with its pictures, saved, and only the real cost is kept", f.body.step === "drawn" && review.model === MODELS.strong.model && review.messages[0].content.filter((x) => x.type === "image").length === 4 && calls(f, "nxq_site_drawing_put").map((x) => x.act).join() === "put,take" && paid.target_actual_micros === 1_500_000 && Number.isInteger(paid.target_actual_micros), [f.body, paid]);
  check("the answer holds no cost, no key and no code", !/sesn_|micros|cents|canvas|draw-1/.test(JSON.stringify(f.body)));
  check("the room being away is not the end of the drawing", get("room away").status === 500 && get("room away").body.reason === "unavailable" && get("room away").work.job && calls(get("room away"), "nxq_ai_settle").length === 0);
  const locked = [...results.values()].filter((r) => calls(r, "nxq_site_design_take").length && r.name !== "busy");
  check("the lock is always let go at the end", locked.length === 19 && locked.every((r) => r.calls.at(-1).name === "nxq_site_design_save" && r.calls.at(-1).args.finished === true && r.calls.at(-1).args.new_work === null), locked.map((r) => r.name));
  check("the client's own id is in every key, so two clients never share one", locked.every((r) => calls(r, "nxq_ai_hold").every((h) => h.target_hold_key.startsWith("11111111-") && h.target_hold_key.length <= 120)));
}

// The planner has its own copy of the rules that read the setup report. Both have to give a service the same name, or a finished design would not fit the plan.
const planner = fs.readFileSync("supabase/functions/prepare-build-plan/index.ts", "utf8"); const cut = (start) => { const from = planner.indexOf(start); return planner.slice(from, planner.indexOf("\n}\n", from) + 3); };
const theirs = new Function(`${stripTypeScriptTypes(["function clean(", "function listFromText(", "function parseSignedSetupReport("].map(cut).join(""))}\nreturn { listFromText, parseSignedSetupReport };`)();
const report = "NXQ WEB WEBSITE SETUP REPORT\nIndustry: Tree care\nServices / products:\nTrimming\nStump removal, brush; hauling\nBrand difference / positioning: We show up.\nBrand colour: #2f4a3a\nEmpty: Not provided\nNXQ MORE INFO REQUEST\nIndustry: other";
check("the planner reads a setup report exactly the same way", JSON.stringify([...theirs.parseSignedSetupReport(report)]) === JSON.stringify([...parseSignedSetupReport(report)]) && readBusiness({ business_name: "A", notes: report }, null).services.join() === theirs.listFromText(theirs.parseSignedSetupReport(report).get("Services / products")).join() && planner.includes('realLines(intake.goals) || setupField(setupFields, "Brand difference / positioning")'));

console.log(failures ? `\n${failures} check(s) failed` : "\nAll AI designer function checks passed (pretend database and AI)");
process.exit(failures ? 1 : 0);
