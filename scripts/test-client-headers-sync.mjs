// Offline test (2026-12-06): the contact form's Cloudflare check was blocked on the live proof site by "script-src 'self'". Client repositories are generated from an older template
// repository, and the builder never overwrote its _headers file. Now both builder paths (v1 list, v2 shared files) sync _headers, and the template's headers allow Cloudflare for
// scripts AND frames. Controls break each rule.
import fs from "node:fs";
import { SHARED_FILES, filesFor } from "../supabase/functions/_shared/multi-page.mjs";

let failures = 0;
function check(name, ok) { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}`); } }
const builder = fs.readFileSync("supabase/functions/build-business-website/index.ts", "utf8");
const headersV1 = fs.readFileSync("templates/business-v1/_headers", "utf8");
const headersV2 = fs.readFileSync("templates/business-v2/_headers", "utf8");
const csp = (text) => (text.match(/Content-Security-Policy:\s*([^\n]+)/) || [])[1] || "";
const directive = (policy, name) => (policy.split(";").map((d) => d.trim()).find((d) => d.startsWith(`${name} `)) || "");

const rules = {
  "the v2 shared files include _headers": () => SHARED_FILES.includes("_headers") && filesFor(["home", "contact"]).shared.includes("_headers"),
  "the v1 file list includes _headers and still ends with assistant.js": (b = builder) => /const blueprintFiles = \[[^\]]*"_headers"[^\]]*"assistant\.js"\]/.test(b),
  "both templates ship the same _headers": (a = headersV1, c = headersV2) => a === c && a.length > 0,
  "scripts may load from Cloudflare's verification host, and only from it besides the site itself": (_a, _c, h = headersV2) => directive(csp(h), "script-src") === "script-src 'self' https://challenges.cloudflare.com",
  "the verification box may be framed from Cloudflare": (_a, _c, h = headersV2) => directive(csp(h), "frame-src") === "frame-src https://challenges.cloudflare.com",
  "the site itself still cannot be framed by others": (_a, _c, h = headersV2) => directive(csp(h), "frame-ancestors") === "frame-ancestors 'none'" && /X-Frame-Options:\s*DENY/.test(h),
};
for (const [name, rule] of Object.entries(rules)) check(name, rule());

// controls: planted bugs must turn the matching rule red
const ctl = (label, rule, ...args) => check(`control: ${label}`, !rules[rule](...args));
ctl("the builder no longer syncs _headers for v1", "the v1 file list includes _headers and still ends with assistant.js", builder.replace('"_headers", ', ""));
ctl("assistant.js is no longer last in the v1 list", "the v1 file list includes _headers and still ends with assistant.js", builder.replace('"analytics.js", "assistant.js"]', '"assistant.js", "analytics.js"]'));
const mutatedHeaders = headersV2.replace("script-src 'self' https://challenges.cloudflare.com", "script-src 'self'");
ctl("the template's scripts lose Cloudflare (the live bug)", "scripts may load from Cloudflare's verification host, and only from it besides the site itself", undefined, undefined, mutatedHeaders);
ctl("the template allows any script host", "scripts may load from Cloudflare's verification host, and only from it besides the site itself", undefined, undefined, headersV2.replace("script-src 'self' https://challenges.cloudflare.com", "script-src 'self' https:"));
ctl("the template's frames lose Cloudflare", "the verification box may be framed from Cloudflare", undefined, undefined, headersV2.replace("frame-src https://challenges.cloudflare.com", "frame-src 'none'"));
ctl("the two templates drift apart", "both templates ship the same _headers", headersV1, headersV2 + "\n# drift");
if (failures) { console.log(`\n${failures} check(s) failed.`); process.exit(1); }
console.log("\nAll client headers sync checks passed (offline).");
