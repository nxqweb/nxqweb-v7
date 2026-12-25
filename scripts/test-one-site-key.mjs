// A GitHub key made for one client's website opens that one website and nothing else. Reads the source; no network. That GitHub accepts these keys shows in the first real build after a deploy.
import fs from "node:fs";
import { oneSiteKey, PUBLIC_ONLY_KEY } from "../supabase/functions/_shared/one-site-key.mjs";

let failures = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : ` - ${detail}`}`); if (!ok) failures += 1; };
const refuses = (...values) => { try { oneSiteKey(...values); return false; } catch { return true; } };

const key = JSON.parse(oneSiteKey("client-site", "write"));
check("a key names exactly one repository and only what the job needs", JSON.stringify(key) === '{"repositories":["client-site"],"permissions":{"contents":"write","metadata":"read"}}');
check("no name, two names or a path: no key at all, never a key for everything", refuses("", "write") && refuses(undefined, "write") && refuses(null, "read") && refuses("a,b", "write") && refuses("owner/repo", "write") && refuses("a", "admin") && refuses("a"));
check("the fallback opens no private code", JSON.stringify(JSON.parse(PUBLIC_ONLY_KEY)) === '{"permissions":{"metadata":"read"}}');

// These create repositories (or only read our own templates), so they cannot name a client's repository.
const EXEMPT = ["provision-project-infrastructure", "provision-storefront", "run-staging-evidence-suite"];
const makers = fs.readdirSync("supabase/functions").filter((name) => fs.existsSync(`supabase/functions/${name}/index.ts`) && fs.readFileSync(`supabase/functions/${name}/index.ts`, "utf8").includes("/access_tokens`"));
const loose = makers.filter((name) => !EXEMPT.includes(name)).filter((name) => {
  const source = fs.readFileSync(`supabase/functions/${name}/index.ts`, "utf8");
  const calls = [...source.matchAll(/github(?:Installation)?Token\((?!opens)([^\n]{0,14})/g)].map((found) => found[1]).filter((argument) => !argument.startsWith("}"));
  return !calls.length || calls.some((argument) => !argument.startsWith("oneSiteKey(") && !argument.startsWith("PUBLIC_ONLY")) || /body: ?JSON\.stringify\(\{ ?permissions/.test(source);
});
check("every other function that makes a key names its one website", makers.length === 8 && loose.length === 0, `${makers.length} makers, loose: ${loose.join(", ")}`);

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll one-site key checks passed.");
process.exit(failures ? 1 : 0);
