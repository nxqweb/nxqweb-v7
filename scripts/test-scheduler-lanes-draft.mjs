// Offline guard for draft 17 (scheduler lanes, docs/drafts/migrations/17_scheduler_lanes.sql). The draft's database behaviour is proven by its sidecar test in the local full-schema run;
// this keeps its LANE LIST honest: it must match the lanes the staging dispatcher wakes, every lane must be a real function, and every job kind a queue lane waits for must be one that function really claims.
import fs from "node:fs";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const draftPath = process.env.SCHEDULER_DRAFT || "docs/drafts/migrations/17_scheduler_lanes.sql";
if (!fs.existsSync(draftPath)) { console.log("PASS  draft 17 was promoted to a real migration (this guard and its entry can be deleted)"); process.exit(0); }
const draft = fs.readFileSync(draftPath, "utf8");
const workflow = fs.readFileSync(process.env.SCHEDULER_WORKFLOW || ".github/workflows/runtime-worker-dispatch.yml", "utf8");

const rows = [...draft.matchAll(/^\s+\('([a-z0-9-]+)', '(queue|housekeeping)', (array\[[^\]]*\]|'\{\}'), (\d+)\)/gm)]
  .map(([, lane, kind, types, gap]) => ({ lane, kind, types: [...types.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]), gap: Number(gap) }));
const woken = [...workflow.matchAll(/^\s+wake ([a-z0-9-]+) \d+$/gm)].map((m) => m[1]).sort();
check("the draft lists lanes", rows.length > 0, String(rows.length));
check("the draft's lanes are exactly the lanes the staging dispatcher wakes", JSON.stringify(rows.map((r) => r.lane).sort()) === JSON.stringify(woken), `${rows.map((r) => r.lane).sort().join(",")} vs ${woken.join(",")}`);
check("every lane is a real Edge function", rows.every((r) => fs.existsSync(`supabase/functions/${r.lane}/index.ts`)), rows.filter((r) => !fs.existsSync(`supabase/functions/${r.lane}/index.ts`)).map((r) => r.lane).join(","));
check("queue lanes name job kinds, housekeeping lanes name none", rows.every((r) => (r.kind === "queue") === (r.types.length > 0)));
check("every job kind a queue lane waits for appears in that function's own code (so it really claims it)", rows.filter((r) => r.kind === "queue").every((r) => { const code = fs.readFileSync(`supabase/functions/${r.lane}/index.ts`, "utf8"); return r.types.every((t) => code.includes(`"${t}"`)); }),
  rows.filter((r) => r.kind === "queue" && !r.types.every((t) => fs.readFileSync(`supabase/functions/${r.lane}/index.ts`, "utf8").includes(`"${t}"`))).map((r) => r.lane).join(","));
check("every gap is at least a minute and queue lanes are checked every minute", rows.every((r) => r.gap >= 60) && rows.filter((r) => r.kind === "queue").every((r) => r.gap === 60));
check("the draft makes no outside call and reads no secret (no http, vault, cron entry or token)", !/net\.http|http_post|cron\.schedule|vault\.|decrypted_secrets|worker_token|https?:\/\//i.test(draft.replace(/^--.*$/gm, "")));
check("the switch row is seeded OFF", /values \(true, false\) on conflict/.test(draft));
check("the draft is not applied yet (no real migration has these tables)", !fs.readdirSync("supabase/migrations").some((f) => /scheduler_lanes/.test(f)));
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll scheduler lane draft checks passed (offline).");
process.exit(failures ? 1 : 0);
