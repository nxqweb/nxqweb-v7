// No AI of ours may ever run in circles or run up a bill. This looks at every deployed function that talks to an AI service and checks the hard stops: one call per run, never inside a
// loop, a time limit, an output limit, and money taken from a capped budget first. A NEW function that calls an AI fails here until it is added below with its stops.
import fs from "node:fs";
import path from "node:path";

let failures = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : ` - ${detail}`}`); if (!ok) failures += 1; };
const root = "supabase/functions";

// What takes the money before the call: "held" = the function asks for it itself, "job" = the database takes it when the job starts (migration 246: per client, each attempt anew,
// and a job has a fixed number of attempts).
const KNOWN = {
  "answer-site-question/ai.ts": { money: "held", by: "nxq_ai_hold", most: "outputTokens", mostIn: "answer-site-question/ai-core.ts" },
  "sort-spoken-products/index.ts": { money: "held", by: "nxq_reserve_platform_usage", most: "maxTokens" },
  "draft-sales-outreach-ai/index.ts": { money: "held", by: "nxq_reserve_platform_usage", most: "maxTokens" },
  "classify-business-change-request/index.ts": { money: "job", by: "claim_next_external_automation_job", most: "maxTokens" },
  "generate-business-build-plan/index.ts": { money: "job", by: "prepare-build-plan", most: "maxTokens" },
};
// Still drafts, checked the same way so they are safe on the day they are adopted. "calls": a job that needs several calls (one per run) has a fixed highest number of them in code.
const DRAFTS = { "answer-portal-help/index.ts": { money: "held", by: "nxq_reserve_platform_usage", most: "outputTokens", mostIn: "answer-site-question/ai-core.ts" }, "design-client-site/index.ts": { money: "held", by: "nxq_ai_hold", most: "maxTokens", calls: { most: 20, in: "_shared/design-parts.mjs", stop: "work.calls >= LIMITS.calls", stopIn: "_shared/ai-designer-steps.mjs" } } };
const draftRoot = "docs/drafts/functions";
const place = (file) => (DRAFTS[file] && !fs.existsSync(path.join(root, file)) ? path.join(draftRoot, file) : path.join(root, file));
// These read the address without ever calling it.
const NO_CALL = new Set(["bootstrap-runtime-vault/index.ts", "_shared/anthropic-messages.ts", "_shared/ai-provider.ts"]);

const files = fs.readdirSync(root, { recursive: true }).map((file) => String(file).replaceAll("\\", "/")).filter((file) => file.endsWith(".ts"));
const callers = files.filter((file) => /ai-provider\.ts|AI_MODEL_PROVIDER_URL|api\.anthropic\.com|api\.openai\.com/.test(fs.readFileSync(path.join(root, file), "utf8")) && !NO_CALL.has(file));
check("every function that calls an AI is on the list with its stops", callers.every((file) => KNOWN[file] || DRAFTS[file]) && Object.keys(KNOWN).every((file) => callers.includes(file)), callers.filter((file) => !KNOWN[file] && !DRAFTS[file]).join(", ") || "a listed one is gone");

// The code from a loop's opening bracket to its closing one.
function loopBodies(source) {
  const found = [];
  for (const match of source.matchAll(/\b(?:for|while)\s*\(|\bdo\s*\{|\bsetInterval\s*\(/g)) {
    let depth = 0;
    let end = match.index;
    let opened = false;
    for (; end < source.length; end += 1) {
      const c = source[end];
      if (c === "{" || c === "(") { depth += 1; if (c === "{") opened = true; }
      if (c === "}" || c === ")") depth -= 1;
      if (depth === 0 && (opened || (c === ";" && end > match.index))) break;
    }
    found.push(source.slice(match.index, end));
  }
  return found;
}
check("the loop finder works", loopBodies("a(); for (const x of y) { await fetch(x); } b();").length === 1 && loopBodies("for (const x of y) { if (z) { fetch(x) } }")[0].includes("fetch(x)") && loopBodies("format(x); fetch(y)").length === 0);

for (const [file, stops] of Object.entries({ ...KNOWN, ...DRAFTS })) {
  const source = fs.readFileSync(place(file), "utf8");
  if (stops.calls) check(`${file}: at most ${stops.calls.most} AI calls for one job, ever`, fs.readFileSync(path.join(root, stops.calls.in), "utf8").match(/\bcalls: (\d+)/)?.[1] === String(stops.calls.most) && fs.readFileSync(path.join(root, stops.calls.stopIn), "utf8").includes(stops.calls.stop));
  check(`${file}: one AI call per run, not in a loop`, (source.match(/await fetch\(/g) ?? []).length === 1 && !loopBodies(source).some((body) => body.includes("fetch(")));
  check(`${file}: the call has a time limit and an output limit`, /setTimeout\(\(\) => controller\.abort\(\)/.test(source) && /signal: controller\.signal/.test(source) && fs.readFileSync(stops.mostIn ? path.join(root, stops.mostIn) : place(file), "utf8").includes(stops.most));
  if (stops.money === "held") check(`${file}: money is held before the call`, source.includes(stops.by) && (file.startsWith("answer-site-question") || source.indexOf(stops.by) < source.indexOf("await fetch(")));
}
const room = fs.readFileSync(`${root}/_shared/drawing-room.mjs`, "utf8"); const rooms = [...room.matchAll(/call\("POST", "\/sessions"[^\n]*/g)].map((m) => m[0]);
check("a drawing room (an AI that works on its own for up to an hour) is only ever opened with a hard stop in dollars, in one place", rooms.length === 1 && rooms[0].includes("budget: limit(cap)") && /max_list_cost/.test(room) && !files.some((file) => /\/v1\/sessions/.test(fs.readFileSync(path.join(root, file), "utf8"))));
const worker = fs.readFileSync(`${root}/prepare-build-plan/index.ts`, "utf8");
check("the two job-based ones only run from a job the database started and paid for", fs.readFileSync(`${root}/classify-business-change-request/index.ts`, "utf8").includes("claim_next_external_automation_job") && worker.includes("claim_next_external_automation_job_v2"));
const migrations = fs.readdirSync("supabase/migrations").sort().map((file) => fs.readFileSync(`supabase/migrations/${file}`, "utf8")).join("\n");
const guard = migrations.slice(migrations.lastIndexOf("create or replace function public.nxq_guard_external_job_transition()"));
check("a job without a money rule cannot start, and every attempt pays anew", /METERING_POLICY_BLOCKER/.test(guard.slice(0, 1500)) && /:attempt:/.test(guard.slice(0, 1500)));
for (const job of ["prepare_build_plan", "classify_website_change_request"]) check(`${job} has a money rule that is not exempt`, new RegExp(`\\('${job}','[a-z_]+','[^']+'::jsonb,\\d+,false,null\\)`).test(migrations));

console.log(failures ? `\n${failures} check(s) failed.` : "\nEvery AI has its stops.");
process.exit(failures ? 1 : 0);
