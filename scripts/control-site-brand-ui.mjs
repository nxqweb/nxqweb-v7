// CONTROL RUN for scripts/test-site-brand-ui.mjs (2026-12-02). A test that cannot fail proves nothing, so this copies the portal rules for the logo and background card to a throwaway
// folder, breaks ONE rule at a time, and demands the test goes red for each. The untouched copy must stay green. The repo is never changed.
// (The card itself is proven in a real browser by scripts/manual/site-brand-e2e.mjs once the parked portal patch is applied; this run covers the pure rules.)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const lib = "src/lib/siteBrand.ts";
const copy = [
  "scripts/test-site-brand-ui.mjs", lib, "src/lib/backgroundRules.ts", "src/lib/logoRules.ts", "src/lib/sitePhotos.ts",
  "docs/drafts/patches/15_portal_brand.patch", "src/components/ClientSiteBrand.tsx", "src/pages/ClientBusinessChanges.tsx", "src/pages/ClientPortal.tsx", "src/lib/websiteBrief.ts",
];
// [name, exact text to find (must occur exactly once in src/lib/siteBrand.ts), text to put instead]
const mutants = [
  ["the check button no longer clears the leftover save message (F12)", `onClick={() => { setMessage(""); void refresh(); }}`, `onClick={() => { void refresh(); }}`, "src/components/ClientSiteBrand.tsx"],
  ["an SVG (or any other kind) can be saved", `if (picked.kind !== "png" && picked.kind !== "jpeg" && picked.kind !== "webp") return {`, `if (false) return {`],
  ["a picture outside the client's own folder is trusted for previews", "const ownFolder = Boolean(clientId) && path.startsWith(`${clientId}/`) && !path.includes(\"..\") && !path.includes(\"\\\\\") && !path.includes(\"//\");", "const ownFolder = true;"],
  ["any background choice text from the database is passed on", ` && modes.includes(settings.background_mode)`, ``],
  ["the 25 MB pick limit is removed", `if (file.size > MAX_PICK_BYTES) return`, `if (false) return`],
  ["a PNG logo may be saved as a lossy picture (it would lose its see-through areas)", `qualities: type === "image/png" ? [1] : [0.92, 0.85, 0.75, 0.6]`, `qualities: [0.92, 0.85]`],
  ["a PNG logo is turned into a JPEG", `picked.kind === "png" ? "image/png" : `, ``],
  ["a big phone photo is refused again (the original is judged against 10 MB)", `bytes: Math.min(picked.bytes, 10 * 1024 * 1024)`, `bytes: picked.bytes`],
  ["the server's own words are shown to the client", `return "That did not work. Nothing was changed; please try again.";`, `return message || "That did not work. Nothing was changed; please try again.";`],
  ["the saved message promises 'right away'", `? "Your logo is saved. It is being checked for safety, then it shows on your website the next time your site is updated."`, `? "Your logo is saved and shows on your website right away."`],
  ["a picture the owner hid is shown as ready", `if (picture.ownerHidden) return {`, `if (false) return {`],
];

const root = fs.mkdtempSync(path.join(os.tmpdir(), "nxq-brand-ui-control-"));
function stage(dir) { for (const rel of copy.filter((r) => fs.existsSync(r))) { const to = path.join(dir, rel); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(rel, to); } }
const run = (dir) => spawnSync("node", ["scripts/test-site-brand-ui.mjs"], { cwd: dir, encoding: "utf8", timeout: 120000 });

let bad = 0;
try {
  const clean = path.join(root, "clean"); stage(clean);
  const base = run(clean);
  const baseOk = base.status === 0 && !/^FAIL/m.test(base.stdout);
  console.log(`${baseOk ? "PASS" : "FAIL"}  untouched copy stays green`);
  if (!baseOk) { bad += 1; console.log((base.stdout + base.stderr).split("\n").filter((l) => /^FAIL|Error/.test(l)).slice(0, 5).join("\n")); }
  mutants.forEach(([name, from, to, file = lib], i) => {
    const dir = path.join(root, `m${i}`); stage(dir);
    const target = path.join(dir, file); const text = fs.readFileSync(target, "utf8");
    if (text.split(from).length !== 2) { bad += 1; console.log(`FAIL  mutant "${name}": the text to break was not found exactly once (the control run is stale)`); return; }
    fs.writeFileSync(target, text.replace(from, () => to));
    const result = run(dir);
    const caught = result.status !== 0 && /^FAIL/m.test(result.stdout);
    if (!caught) bad += 1;
    console.log(`${caught ? "PASS" : "FAIL"}  test goes red when: ${name}`);
  });
} finally { fs.rmSync(root, { recursive: true, force: true }); }
console.log(bad ? `\n${bad} control check(s) failed: the test would not notice a broken rule.` : `\nAll ${mutants.length + 1} control checks passed: each broken rule turned the test red.`);
process.exit(bad ? 1 : 0);
