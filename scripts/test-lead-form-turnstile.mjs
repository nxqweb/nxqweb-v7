// Offline test (2026-12-06): the contact form must tell "the verification script did not load" apart from "the script loaded but drawing the check failed" (for example a wrongly
// set site key). Before, both showed "Verification failed to load", which hid the real cause on the proof site. Both templates ship the same lead-form.js. Controls break each rule.
import fs from "node:fs";

let failures = 0;
function check(name, ok) { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}`); } }

const rules = {
  "drawing the check is inside its own try/catch": (s) => /try \{\s*const container = wrapper\.querySelector\("#nxq-turnstile"\);[\s\S]*?turnstile\.render\(container,[\s\S]*?\} catch \(error\) \{/.test(s),
  "a render failure says the check could not start, logs the reason and turns Send off": (s) => /catch \(error\) \{[^}]*console\.warn\("Verification could not start:"[\s\S]*?submit\.disabled = true;[\s\S]*?"Verification could not start\. Please use the phone or email option instead\."/.test(s),
  "only a script that did not load says 'failed to load', and Send is off then too": (s) => /\.catch\(\(\) => \{\s*if \(submit\) submit\.disabled = true;\s*if \(status\) status\.textContent = "Verification failed to load\./.test(s),
  "a blocked script still rejects (error event and missing turnstile.render)": (s) => /script\.addEventListener\("error", \(\) => reject\(/.test(s) && /window\.turnstile\?\.render \? resolve\(window\.turnstile\) : reject\(/.test(s),
  "the site key is only passed from the config, never typed into the file": (s) => /sitekey: challengeSiteKey,/.test(s) && !/0x4[A-Za-z0-9_-]{10,}/.test(s),
};
const files = { v1: fs.readFileSync("templates/business-v1/lead-form.js", "utf8"), v2: fs.readFileSync("templates/business-v2/lead-form.js", "utf8") };
check("both templates ship byte-identical lead-form.js", files.v1 === files.v2);
for (const [name, rule] of Object.entries(rules)) check(name, rule(files.v1) && rule(files.v2));

// controls: planted bugs must turn the matching rule red
const plant = (label, rule, from, to) => check(`control: ${label}`, files.v2.includes(from) && !rules[rule](files.v2.split(from).join(to)));
plant("render is moved out of its try block", "drawing the check is inside its own try/catch", "try {\n            const container", "{\n            const container");
plant("the render failure message goes back to 'failed to load'", "a render failure says the check could not start, logs the reason and turns Send off", '"Verification could not start. Please use', '"Verification failed to load. Please use');
plant("the render failure no longer logs why", "a render failure says the check could not start, logs the reason and turns Send off", 'console.warn("Verification could not start:"', 'void ("Verification could not start:"');
plant("a load failure leaves Send on", "only a script that did not load says 'failed to load', and Send is off then too", "          if (submit) submit.disabled = true;\n          if (status) status.textContent = \"Verification failed to load.", "          if (status) status.textContent = \"Verification failed to load.");
plant("a blocked script no longer rejects", "a blocked script still rejects (error event and missing turnstile.render)", 'script.addEventListener("error", () => reject(', 'script.addEventListener("error", () => resolve(');
// Each kind of work counts against its own allowance (2026-12-28): visits against bandwidth, api_requests only for calls to an outside service.
const visits = fs.readFileSync("supabase/functions/ingest-business-analytics/index.ts", "utf8"), lead = fs.readFileSync("supabase/functions/ingest-business-lead/index.ts", "utf8");
const visitsApart = (s) => [...s.matchAll(/target_resources:\{([^}]*)\}/g)].map((m) => m[1]).join() === "bandwidth_bytes:payloadSize";
const checkOnlyWhenUsed = (s) => (s.match(/api_requests:/g) || []).length === 1 && /if\(challengeUsesProvider\)\{const challengeAuthorization=await admin\.rpc\([^;]*api_requests:1/.test(s) && /finally\{if\(challengeUsesProvider\)await admin\.rpc\("nxq_finalize_economic_usage"/.test(s);
check("website visits are counted apart from the allowance other work needs", visitsApart(visits));
check("only a contact form that really asks an outside service takes from that allowance", checkOnlyWhenUsed(lead));
check("control: visits take from it again", !visitsApart(visits.replace("{bandwidth_bytes:payloadSize}", "{api_requests:1,bandwidth_bytes:payloadSize}")));
check("control: every message takes from it again", !checkOnlyWhenUsed(lead.replace("if(challengeUsesProvider){const", "{const")));
if (failures) { console.log(`\n${failures} check(s) failed.`); process.exit(1); }
console.log("\nAll lead-form Turnstile checks passed (offline).");
