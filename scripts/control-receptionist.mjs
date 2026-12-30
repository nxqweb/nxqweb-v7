// CONTROL RUN for scripts/test-receptionist.mjs (2026-12-02). A test that cannot fail proves nothing, so this copies the draft receptionist code to a throwaway folder,
// breaks ONE safety rule at a time, and demands that the test goes red for each. It also demands that the untouched copy stays green.
// Read-only for the repo: everything happens in a temp folder that is removed at the end. No network, no keys. Run: `npm run test:receptionist-control`.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const fn = "docs/drafts/functions/receptionist-call-webhook";
const sqlFile = "supabase/migrations/306_ai_receptionist.sql";
const copy = ["scripts/test-receptionist.mjs", "scripts/edge-function-manifest.mjs", "supabase/config.toml", sqlFile, `${fn}/core.ts`, `${fn}/provider.ts`, `${fn}/guard.ts`, `${fn}/index.ts`, `${fn}/README.md`];

// [name, file, exact text to find (must occur exactly once), text to put instead]
const mutants = [
  ["the AI disclosure is dropped from the opening", `${fn}/core.ts`, "return `${DISCLOSURE_PREFIX} answering for ${name}. This call may be recorded or transcribed. How can I help you today?`;", "return `Hi, ${name} here. How can I help you today?`;"],
  ["the code switch is ignored", `${fn}/core.ts`, `if (!config.enabled) return fixed("switched_off");`, ``],
  ["a missing cost estimate no longer stops the call", `${fn}/core.ts`, `if (perMinute === null || !Number.isInteger(perMinute) || perMinute <= 0 || perMinute > 10_000) return fixed("cost_estimate_missing");`, ``],
  ["a refused platform cost reservation no longer blocks the call", `${fn}/core.ts`, `if (!granted) {`, `if (false) {`],
  ["any refusal with a hand-off number now forwards the call", `${fn}/core.ts`, `if (forwardTo && (started.reason === "minute_cap_reached" || started.reason === "busy"))`, `if (forwardTo)`],
  ["the cost estimate rounds minutes DOWN", `${fn}/core.ts`, `Math.ceil(maxSeconds / 60) * perMinute`, `Math.floor(maxSeconds / 60) * perMinute`],
  ["a repeated 'started' event starts the AI again", `${fn}/core.ts`, "  if (started.idempotent) return { action: \"already_started\", callId: String(started.call_id) };\n", ""],
  ["a business fact can fake the facts marker", `${fn}/core.ts`, `.replace(/BUSINESS FACTS/gi, "facts")`, ``],
  ["links in caller text are kept", `${fn}/core.ts`, `"[link removed]"`, `"$&"`],
  ["an emergency word no longer raises the urgency", `${fn}/core.ts`, `  if (isEmergency(reason, customKeywords)) return "emergency";\n`, ``],
  ["a lead with no details is still created", `${fn}/core.ts`, `if ((outcome === "lead_created" || outcome === "booking_requested") && !hasDetails) outcome = "no_answer";`, ``],
  ["cost is settled even when recording the call failed", `${fn}/core.ts`, `if (!finished || finished.ok !== true) return`, `if (false) return`],
  ["an overrun is settled above what was reserved", `${fn}/core.ts`, `detail: { actual_cents: event.costCents, reserved_cents: reserved } }); await deps.finalizeCost(key, reserved);`, `detail: { actual_cents: event.costCents, reserved_cents: reserved } }); await deps.finalizeCost(key, event.costCents);`],
  ["a call that ends after the switch is turned off is no longer settled", `${fn}/core.ts`, `  const alerts: Alert[] = [];\n  let call: Awaited`, `  const alerts: Alert[] = [];\n  if ((config as { enabled?: boolean }).enabled === false) return { ok: true, status: "ignored", reason: "switched_off", alerts };\n  let call: Awaited`],
  ["an already-settled call is settled again", `${fn}/core.ts`, `  if (call.status === "finished") return { ok: true, status: "already_applied", alerts };\n`, ``],
  ["a stuck call's cost reservation is released", `${fn}/core.ts`, `  return { count: ids.length,`, `  const release = true; void release;\n  return { count: ids.length,`],
  ["the replay window is removed", `${fn}/provider.ts`, `if (Math.abs(nowSeconds - timestamp) > REPLAY_WINDOW_SECONDS) return false;`, ``],
  ["any signature is accepted", `${fn}/provider.ts`, `return signatures.some((signature) => constantTimeEqualText(expected, signature));`, `return true;`],
  ["a silly call duration is trusted", `${fn}/provider.ts`, `Math.min(Math.max(Math.trunc(duration), 0), 86400)`, `Math.trunc(duration)`],
  ["the handler no longer checks the signature", `${fn}/index.ts`, `    if (!(await provider.verify(raw, lower, secret("NXQ_RECEPTIONIST_WEBHOOK_SECRET"), Math.floor(Date.now() / 1000)))) return respond({ ok: false, error: "Invalid signature." }, 401);\n`, ``],
  ["the handler's off switch is removed", `${fn}/index.ts`, `  if (!on("NXQ_RECEPTIONIST_ENABLED")) return respond({ ok: false, error: "The receptionist is switched off." }, 503);\n`, ``],
  ["the body size limit is removed", `${fn}/index.ts`, `    if (total > MAX_BODY_BYTES) { await reader.cancel(); return null; }\n`, ``],
  ["the migration lets any signed-in user start a call", sqlFile, `revoke all on function public.nxq_receptionist_start_call(text, text, text, text) from public, anon, authenticated;`, `grant execute on function public.nxq_receptionist_start_call(text, text, text, text) to authenticated;`],
  ["the minute ledger is no longer append-only for the service role", sqlFile, `revoke all on table public.receptionist_minutes_ledger from service_role;\n`, ``],
];

const root = fs.mkdtempSync(path.join(os.tmpdir(), "nxq-receptionist-control-"));
function stage(dir) {
  for (const rel of copy) { const to = path.join(dir, rel); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(rel, to); }
  fs.mkdirSync(path.join(dir, "supabase/migrations"), { recursive: true });
}
const runTest = (dir) => spawnSync("node", ["scripts/test-receptionist.mjs"], { cwd: dir, encoding: "utf8", timeout: 120000 });

let bad = 0;
try {
  const clean = path.join(root, "clean"); stage(clean);
  const baseline = runTest(clean);
  const baselineOk = baseline.status === 0 && !/^FAIL/m.test(baseline.stdout);
  console.log(`${baselineOk ? "PASS" : "FAIL"}  untouched copy stays green`);
  if (!baselineOk) { bad += 1; console.log(baseline.stdout.split("\n").filter((l) => l.startsWith("FAIL")).join("\n")); }
  mutants.forEach(([name, file, from, to], i) => {
    const dir = path.join(root, `m${i}`); stage(dir);
    const target = path.join(dir, file); const text = fs.readFileSync(target, "utf8");
    if (text.split(from).length !== 2) { bad += 1; console.log(`FAIL  mutant "${name}": the text to break was not found exactly once (the control run is stale)`); return; }
    fs.writeFileSync(target, text.replace(from, () => to));
    const result = runTest(dir);
    // Red means a named check failed (a FAIL line) AND the run exited non-zero. A crash with no FAIL line does not count: it would not prove the rule is tested.
    const caught = result.status !== 0 && /^FAIL/m.test(result.stdout);
    if (!caught) bad += 1;
    console.log(`${caught ? "PASS" : "FAIL"}  test goes red when: ${name}`);
  });
} finally { fs.rmSync(root, { recursive: true, force: true }); }
console.log(bad ? `\n${bad} control check(s) failed: the test would not notice a broken rule.` : `\nAll ${mutants.length + 1} control checks passed: each broken rule turned the test red.`);
process.exit(bad ? 1 : 0);
