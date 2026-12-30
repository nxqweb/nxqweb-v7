// CONTROL RUN for scripts/test-receptionist-knowledge.mjs (2026-12-15). Copies the draft receptionist code to a throwaway folder, breaks ONE rule of the knowledge card at a
// time, and demands that the test goes red for each (a named FAIL line and a non-zero exit). Read-only for the repo; no network, no keys. Run: node scripts/control-receptionist-knowledge.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const fn = "docs/drafts/functions/receptionist-call-webhook";
const k = `${fn}/knowledge.ts`;
const copy = ["scripts/test-receptionist-knowledge.mjs", `${fn}/core.ts`, `${fn}/provider.ts`, `${fn}/index.ts`, k];
// Not included on purpose: the 50-line cap in push() (the per-source caps already stop the list at 49 lines, and buildFactsBlock caps at 50 again, so no input reaches it).
// [name, file, exact text (once), replacement]
const mutants = [
  ["prices are no longer cut out", k, `const noMoney = text.replace(MONEY, "[price on request]");`, `const noMoney = text;`],
  ["a price written after the number slips through", k, "|${NUM}\\\\s?[$€£¥₹]|", "|"],
  ["a price eats the comma after it", k, "const NUM = String.raw`\\d(?:[\\d.,]*\\d)?`;", "const NUM = String.raw`\\d[\\d.,]*`;"],
  ["the contact phone is read out", k, `  const email = clean(business.contact_email, 120);`, `  push(clean(business.contact_phone, 40));\n  const email = clean(business.contact_email, 120);`],
  ["a closed booking page still lists appointments", k, `if (booking && booking.open) {`, `if (booking) {`],
  ["hidden services are offered by phone", k, `.filter((s) => s.active === true)`, ``],
  ["a request is presented as a confirmed appointment", k, ` A request is not a confirmed appointment; the business replies to confirm.`, ``],
  ["a description for a service the business does not offer is read out", k, ` && services.some((s) => s.toLowerCase() === service.toLowerCase())`, ``],
  ["broken hours rows are guessed instead of dropped", k, ` || !start || !end || end <= start) continue;`, `) continue;`],
  ["the business's own answers are not capped (services and hours fall off the list)", k, `list(input.answers).slice(0, MAX_ANSWERS)`, `list(input.answers)`],
  ["repeated lines are kept twice", k, ` && !facts.includes(line))`, `)`],
  ["more than three trust points", k, `.slice(0, MAX_TRUST)`, ``],
  ["the AI-written About text comes before the business's own answers", k, `  // 2. the business's own answers`, `  { const about0 = clean(content.about_summary, 400); push(about0 ? \`About the business: \${about0}\` : null); }\n  // 2. the business's own answers`],
  ["the webhook goes back to answers only", `${fn}/index.ts`, `return buildBusinessKnowledge({ buildPlan: project.error ? null : project.data?.build_plan, answers: entries.error ? [] : entries.data || [], booking });`, `return (entries.data || []).map((row: { question: string; answer: string }) => \`Q: \${row.question} A: \${row.answer}\`);`],
  ["the webhook reads booking facts from a page that is off", `${fn}/index.ts`, `.eq("public_enabled", true).eq("status", "ready").maybeSingle(),`, `.maybeSingle(),`],
];

const root = fs.mkdtempSync(path.join(os.tmpdir(), "nxq-knowledge-control-"));
const stage = (dir) => { for (const rel of copy) { const to = path.join(dir, rel); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(rel, to); } };
const runTest = (dir) => spawnSync("node", ["scripts/test-receptionist-knowledge.mjs"], { cwd: dir, encoding: "utf8", timeout: 120000 });

let bad = 0;
try {
  const clean = path.join(root, "clean"); stage(clean);
  const baseline = runTest(clean);
  const baselineOk = baseline.status === 0 && !/^FAIL/m.test(baseline.stdout);
  console.log(`${baselineOk ? "PASS" : "FAIL"}  untouched copy stays green`);
  if (!baselineOk) { bad += 1; console.log(`${baseline.stdout}${baseline.stderr}`.split("\n").filter((l) => /FAIL|Error/.test(l)).join("\n")); }
  mutants.forEach(([name, file, from, to], i) => {
    const dir = path.join(root, `m${i}`); stage(dir);
    const target = path.join(dir, file); const text = fs.readFileSync(target, "utf8");
    if (text.split(from).length !== 2) { bad += 1; console.log(`FAIL  mutant "${name}": the text to break was not found exactly once (the control run is stale)`); return; }
    fs.writeFileSync(target, text.replace(from, () => to));
    const result = runTest(dir);
    const caught = result.status !== 0 && /^FAIL/m.test(result.stdout);
    if (!caught) bad += 1;
    console.log(`${caught ? "PASS" : "FAIL"}  test goes red when: ${name}`);
  });
} finally { fs.rmSync(root, { recursive: true, force: true }); }
console.log(bad ? `\n${bad} control problem(s).` : `\nControl run passed: all ${mutants.length} mutants caught.`);
process.exit(bad ? 1 : 0);
