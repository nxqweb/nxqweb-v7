// Offline test: the company's own website on watch (draft 57). The rules of the saved-version check, the real worker with pretend services, and the owner's card.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { houseBackupResult, liveCommit } from "../supabase/functions/_shared/house-site.mjs";
import { houseCheckLines, readLiveVersion } from "../src/lib/houseSite.ts";
import { versionJson } from "../src/lib/publicPages.ts";

let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : ` ${detail}`}`); if (!ok) failed += 1; };
const [live, older, head] = ["a", "b", "c"].map((letter) => letter.repeat(40));
const versionOf = (commit) => versionJson({ COMMIT_REF: commit, BRANCH: "release/live", REPOSITORY_URL: "https://github.com/some-company/some-app" });
const version = versionJson({ COMMIT_REF: live, BRANCH: "release/live", REPOSITORY_URL: "https://github.com/some-company/some-app" });

check("the worker reads the version file the build writes", liveCommit(version) === live);
check("a home page, an empty answer or a made-up version is never taken for a version", ["<!doctype html>", "", null, "null", '{"commit":null}', '{"commit":"main"}', `{"commit":"${live}../x"}`].every((text) => liveCommit(text) === null));
check("the live version counts as saved only when it is part of the branch", houseBackupResult({ live, head, comparison: "ahead" }).healthy && houseBackupResult({ live, head: live, comparison: "identical" }).healthy
  && ["behind", "diverged", ""].every((comparison) => !houseBackupResult({ live, head, comparison }).healthy) && !houseBackupResult({ live: "", head, comparison: "ahead" }).healthy);
check("the card needs a full version: commit, branch and repository", readLiveVersion(version)?.repository === "some-company/some-app" && readLiveVersion(versionJson({ COMMIT_REF: live })) === null && readLiveVersion("<!doctype html>") === null);
const lines = houseCheckLines([{ type: "backup_check", ok: false, at: "2026-12-25T00:00:00Z" }, { type: "uptime_check", ok: true, at: "2026-12-25T00:00:00Z" }, { type: "something_new", ok: true, at: "" }]);
check("results are shown in plain words, the most important first, and unknown ones are left out", lines.map((line) => line.text).join("|") === "Website is up|The live version was not found in the saved code");
const sql = fs.readdirSync("supabase/migrations").map((file) => `supabase/migrations/${file}`).concat("docs/drafts/migrations/57_house_site.sql").filter((file) => fs.existsSync(file)).map((file) => fs.readFileSync(file, "utf8")).join("\n");
check("the card calls functions that exist in the database update", ["owner_house_site_overview", "owner_watch_house_site"].every((name) => fs.readFileSync("src/components/OwnerHouseSite.tsx", "utf8").includes(`"${name}"`) && sql.includes(`function public.${name}(`)));

const scenarios = [
  { name: "own site, branch is ahead", house: true, recorded: live, version, head, compare: "ahead" },
  { name: "own site, newly published", house: true, recorded: older, version, head, compare: "ahead" },
  { name: "own site, live code is gone", house: true, recorded: older, version, head, compareStatus: 404 },
  { name: "own site, live code is on another branch", house: true, recorded: older, version, head, compare: "diverged" },
  { name: "own site, no version file yet", house: true, recorded: older, version: "<!doctype html>", head, compare: "ahead" },
  { name: "own site, GitHub is down", house: true, recorded: live, version, head, compareStatus: 502 },
  { name: "client site, up to date", house: false, recorded: head, version, head },
  { name: "client site, not the newest code", house: false, recorded: older, version, head },
  { name: "client went back on purpose", house: false, recorded: older, wentBackTo: older, version, head },
  { name: "client went back once, published since", house: false, recorded: live, wentBackTo: older, version, head },
  { name: "own site, published between two looks", house: true, recorded: older, looks: [{ version: versionOf(older), page: "one" }, { version, page: "two" }, { version, page: "two" }, { version, page: "two" }] },
  { name: "own site, changed without a publish", house: true, recorded: older, looks: [{ version, page: "two" }, { version, page: "hacked" }, { version, page: "hacked" }, { version, page: "hacked" }] },
  { name: "own site, does not say its version", house: true, recorded: older, looks: [{ version: "<!doctype html>", page: "one" }, { version: "<!doctype html>", page: "two" }, { version: "<!doctype html>", page: "two" }] },
  { name: "client site, page changed on its own", house: false, recorded: head, looks: [{ page: "one" }, { page: "hacked" }, { page: "hacked" }] },
  { name: "client site, before the database update", house: "no column", recorded: head, version, head },
];
const harness = path.resolve("scripts/lib/maintenance-worker-harness.mjs");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "house-run-"));
const map = path.join(dir, "import-map.json");
const pretend = `${pathToFileURL(harness).href}?pretend`;
fs.writeFileSync(map, JSON.stringify({ imports: { "npm:@supabase/supabase-js@2": pretend, "npm:jose@6": pretend } }));
const deno = path.resolve("node_modules/.bin", process.platform === "win32" ? "deno.cmd" : "deno");
const run = spawnSync(deno, ["run", "--no-config", "--node-modules-dir=manual", "--no-check", "--allow-env", "--allow-read", `--import-map=${map}`, harness, JSON.stringify(scenarios)], { encoding: "utf8", timeout: 60000 });
fs.rmSync(dir, { recursive: true, force: true });
const results = new Map(run.stdout.split("\n").filter((line) => line.startsWith("{")).map((line) => JSON.parse(line)).map((item) => [item.name, item]));
check("every scenario ran in the real worker", results.size === scenarios.length, run.stderr.slice(0, 600));
if (results.size === scenarios.length) {
  const at = (name) => results.get(name);
  const said = (name) => JSON.stringify(at(name));
  const ahead = at("own site, branch is ahead");
  check("newer unpublished code raises no alarm for the own site", ahead.completed && !ahead.failed && ahead.saved.length === 0 && ahead.body.result.live_version_in_history, said("own site, branch is ahead"));
  check("GitHub is asked about the live version, against the branch", ahead.web.some((url) => url === `https://api.github.com/repos/some-company/some-app/compare/${live}...release%2Flive?per_page=1`), said("own site, branch is ahead"));
  const fresh = at("own site, newly published");
  check("after a publish the record moves to the version that is live now", fresh.completed && fresh.saved.length === 1 && fresh.saved[0].last_deployed_commit === live, said("own site, newly published"));
  for (const name of ["own site, live code is gone", "own site, live code is on another branch", "own site, GitHub is down"]) check(`${name}: raises an alarm and leaves the record alone`, at(name).failed && !at(name).completed && at(name).saved.length === 0, said(name));
  const old = at("own site, no version file yet");
  check("without a version file it checks the version on record", old.completed && old.saved.length === 0 && old.web.some((url) => url.includes(`/compare/${older}...`)), said("own site, no version file yet"));
  const clients = scenarios.filter((item) => item.name.startsWith("client site") && !item.looks).map((item) => at(item.name));
  check("client sites are checked as before: newest code or an alarm, nothing extra is read or written", clients.map((item) => item.completed).join() === "true,false,true" && clients[1].failed
    && clients.every((item) => item.saved.length === 0 && item.web.filter((url) => url.startsWith("https://api.github.com/")).length === 2), JSON.stringify(clients));
  check("publishing the own site is never taken for a break-in, although the record is a day behind", at("own site, published between two looks").alerts.length === 0 && at("own site, published between two looks").watch.commit === live, said("own site, published between two looks"));
  check("the own site changing without a publish raises one alarm", at("own site, changed without a publish").alerts.join() === "page_changed_without_update", said("own site, changed without a publish"));
  check("without a version nothing is judged and the check itself does not fail", at("own site, does not say its version").alerts.length === 0 && !at("own site, does not say its version").failed, said("own site, does not say its version"));
  check("a client's website is watched as before", at("client site, page changed on its own").alerts.join() === "page_changed_without_update", said("client site, page changed on its own"));
  const back = at("client went back on purpose");
  check("an older version the owner put back raises no alarm, until something else is published", back.completed && back.body.result.older_version_on_purpose === true && at("client went back once, published since").failed, said("client went back on purpose"));
}
console.log(failed ? `\n${failed} house site check(s) failed.` : "\nAll house site checks passed.");
process.exit(failed ? 1 : 0);
