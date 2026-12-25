// When does a changed live page raise an alarm, and when not (supabase/functions/_shared/page-watch.mjs). No network.
import fs from "node:fs";
import { fingerprint, ownAssets, watchPage } from "../supabase/functions/_shared/page-watch.mjs";

let failures = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : ` - ${detail}`}`); if (!ok) failures += 1; };
// Plays a list of looks [published version, page, publish finished?] and gives back the numbers of the looks that raised an alarm.
const play = (looks) => { let watch = null; const alarms = []; looks.forEach(([commit, print, settled = true], index) => { const seen = watchPage({ previous: watch, commit, settled, print }); watch = seen.watch; if (seen.changed) alarms.push(index); }); return alarms.join(); };

check("a page that stays the same is quiet", play([["v1", "a"], ["v1", "a"], ["v1", "a"]]) === "");
check("a changed page without a publish raises one alarm, on the second look", play([["v1", "a"], ["v1", "x"], ["v1", "x"], ["v1", "x"], ["v1", "x"]]) === "2");
check("our own publish is quiet", play([["v1", "a"], ["v2", "b"], ["v2", "b"]]) === "");
check("a publish whose page shows up just before our note is quiet", play([["v1", "a"], ["v1", "b"], ["v2", "b"], ["v2", "b"]]) === "");
check("looks during a publish are not judged", play([["v1", "a"], ["v1", "b", false], ["v1", "b", false], ["v2", "b"]]) === "");
check("a page put back and changed again raises a second alarm", play([["v1", "a"], ["v1", "x"], ["v1", "x"], ["v1", "a"], ["v1", "x"], ["v1", "x"]]) === "2,5");
check("a second, different change raises its own alarm", play([["v1", "a"], ["v1", "x"], ["v1", "x"], ["v1", "y"], ["v1", "y"]]) === "2,4");
check("a site that is down or never published is not judged", play([["v1", "a"], ["v1", null], ["", "x"], ["v1", "a"]]) === "");
const html = `<link rel="stylesheet" href="/styles.css"><script src="site.js?v=2"></script><script src="https://elsewhere.test/a.js"></script><link rel="icon" href="/icon.png"><script>inline()</script>`;
check("its own scripts and styles are looked at, others are not", ownAssets(html, "https://shop.test/").join() === "https://shop.test/styles.css,https://shop.test/site.js?v=2");
check("a fingerprint changes with one letter", await fingerprint(["a", "b"]) !== await fingerprint(["ab"]) && await fingerprint(["a"]) === await fingerprint(["a"]));
const worker = fs.readFileSync("supabase/functions/run-website-maintenance/index.ts", "utf8");
check("the alarm is written after the check is completed, because completing closes open alerts", worker.indexOf('rpc("complete_website_maintenance_task"') < worker.indexOf('"page_changed_without_update"'));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll page watch checks passed.");
process.exit(failures ? 1 : 0);
