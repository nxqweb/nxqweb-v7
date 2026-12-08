// CONTROL RUN for scripts/test-creator-links.mjs (2026-12-07). Breaks ONE rule at a time in a throwaway copy and demands the test goes red. The untouched copy must stay green.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const files = ["templates/business-v2/app.js", "templates/business-v2/index.html", "templates/business-v2/styles.css", "supabase/functions/_shared/creator-links.mjs", "supabase/functions/prepare-build-plan/index.ts", "supabase/functions/build-business-website/index.ts", "src/pages/ClientPortal.tsx", "src/lib/websiteBrief.ts"];
const mutants = [
  ["only the last word is tried as the address", "supabase/functions/_shared/creator-links.mjs", "if (found) { url = safeHttpsUrl(found[0]); before = line.slice(0, found.index); }\n    else {", "if (false) { }\n    else {"],
  ["internal-style hosts and ports are accepted", "supabase/functions/_shared/creator-links.mjs", "if (url.port || /\\.(localhost|local|internal|lan|home\\.arpa)$/.test(host)) return \"\";\n", ""],
  ["the template accepts internal-style hosts", "templates/business-v2/app.js", "|| /\\.(localhost|local|internal|lan|home\\.arpa)$/.test(host)", ""],
  ["javascript links are accepted", "supabase/functions/_shared/creator-links.mjs", "if (url.protocol !== \"https:\" || url.username || url.password) return \"\";", "if (url.username || url.password) return \"\";"],
  ["passwords in addresses are accepted", "supabase/functions/_shared/creator-links.mjs", "if (url.protocol !== \"https:\" || url.username || url.password) return \"\";", "if (url.protocol !== \"https:\") return \"\";"],
  ["plain http is kept as http", "supabase/functions/_shared/creator-links.mjs", "if (/^http:\\/\\//i.test(text)) text = `https://${text.slice(7)}`;\n  else if", "if (false) text = text;\n  else if"],
  ["hosts are not checked at all (IPs, localhost, one-word hosts)", "supabase/functions/_shared/creator-links.mjs", "if (!host.includes(\".\") || host === \"localhost\" || /^[\\d.]+$/.test(host) || host.includes(\":\") || !/^[a-z0-9.-]+$/.test(host) || !/[a-z]{2,}$/.test(host)) return \"\";", "if (!host) return \"\";"],
    ["the kind is trusted from storage", "supabase/functions/_shared/creator-links.mjs", "out.push({ label, url, kind: linkKind(host) });", "out.push({ label, url, kind: entry.kind || linkKind(host) });"],
  ["the kind matches anywhere in the host", "supabase/functions/_shared/creator-links.mjs", "host === domain || host.endsWith(`.${domain}`)", "host.includes(domain)"],
  ["labels with tags are kept", "supabase/functions/_shared/creator-links.mjs", "if (UNSAFE_LABEL.test(label)) continue;", ""],
  ["any number of links", "supabase/functions/_shared/creator-links.mjs", "if (out.length >= MAX_LINKS) break;\n  }\n  return out;\n}\n\n// What the builder", "\n  }\n  return out;\n}\n\n// What the builder"],
  ["duplicates are kept", "supabase/functions/_shared/creator-links.mjs", "if (!url || seen.has(url)) continue;", "if (!url) continue;"],
  ["colons are not swapped, so the report breaks", "supabase/functions/_shared/creator-links.mjs", ".map((line) => clean(line, MAX_LABEL + MAX_URL + 10).replaceAll(\":\", COLON_STAND_IN))", ".map((line) => clean(line, MAX_LABEL + MAX_URL + 10))"],
  ["the planner never reads the links", "supabase/functions/prepare-build-plan/index.ts", "creator_links: parseCreatorLinks(setupField(setupFields, CREATOR_LINKS_LABEL))", "creator_links: []"],
  ["the builder never writes the links", "supabase/functions/build-business-website/index.ts", "    ...creatorLinksConfigExtra(buildPlan.creator_links),\n", ""],
  ["the form forgets the box", "src/pages/ClientPortal.tsx", "htmlFor=\"creator-links\"", "htmlFor=\"creator-linkz\""],
  ["one report builder forgets the links", "src/pages/ClientPortal.tsx", "        ``, `${CREATOR_LINKS_LABEL}:`, creatorLinksReportText(creatorLinksText) || \"Not provided\",\n", ""],
  ["the saved report does not refill the box", "src/pages/ClientPortal.tsx", "setCreatorLinksText(getSetupReportValue(setupFields, CREATOR_LINKS_LABEL).replaceAll(LINK_COLON_STAND_IN, \":\"));", "void 0;"],
  ["the label drifts between form and planner", "src/lib/websiteBrief.ts", "\"Links to show on the site (optional)\"", "\"Links to show (optional)\""],
  ["the section ships visible", "templates/business-v2/index.html", "aria-labelledby=\"creator-links-heading\" hidden>", "aria-labelledby=\"creator-links-heading\">"],
  ["the template skips its own check on https", "templates/business-v2/app.js", "if (url.protocol !== 'https:' || url.username", "if (url.username"],
  ["the template accepts a link with no label", "templates/business-v2/app.js", " || !item.label.trim()) return null;", ") return null;"],
  ["links open in the same window with no rel", "templates/business-v2/app.js", "a.rel = 'noopener noreferrer nofollow';", "a.rel = '';"],
  ["the label is parsed as HTML", "templates/business-v2/app.js", "name.textContent = item.label;", "name.innerHTML = item.label;"],
  ["cards have no focus style", "templates/business-v2/styles.css", ".link-card:hover, .link-card:focus-visible {", ".link-card:hover {"],
];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "creator-links-control-"));
function stage(name, mutant) {
  const dir = path.join(tmp, name);
  for (const f of files) { const to = path.join(dir, f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(f, to); }
  if (mutant) {
    const [, file, from, to] = mutant;
    const target = path.join(dir, file);
    const text = fs.readFileSync(target, "utf8");
    if (!text.includes(from)) { console.log(`SETUP ERROR  the text to break is not in ${file}: ${from.slice(0, 70)}`); process.exit(2); }
    fs.writeFileSync(target, text.replace(from, to));
  }
  return dir;
}
const run = (dir) => spawnSync(process.execPath, [path.resolve("scripts/test-creator-links.mjs")], { env: { ...process.env, LINKS_ROOT: dir }, encoding: "utf8" });
let bad = 0;
const base = run(stage("clean", null));
if (base.status !== 0) { bad += 1; console.log("FAIL  the untouched copy is not green\n" + base.stdout); } else console.log("PASS  the untouched copy is green");
for (const m of mutants) {
  const r = run(stage(m[0].replace(/\W+/g, "-").slice(0, 40), m));
  if (r.status === 0) { bad += 1; console.log(`FAIL  the test stayed green when: ${m[0]}`); } else console.log(`PASS  the test goes red when: ${m[0]}`);
}
fs.rmSync(tmp, { recursive: true, force: true });
if (bad) { console.log(`\n${bad} control(s) failed.`); process.exit(1); }
console.log("\nAll controls behaved: every planted bug was caught.");
