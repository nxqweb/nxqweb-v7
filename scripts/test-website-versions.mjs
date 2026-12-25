// "Go back to this version": which versions are offered, and that nothing is touched unless the wanted one really is there. A pretend Netlify, no network.
import { goBack, liveVersions, readVersions } from "../supabase/functions/_shared/website-versions.mjs";

let failures = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : ` - ${detail}`}`); if (!ok) failures += 1; };
const id = (letter) => letter.repeat(24); const commit = (letter) => letter.repeat(40);
const deploy = (letter, extra = {}) => ({ id: id(letter), state: "ready", context: "production", commit_ref: commit(letter), created_at: `2026-12-0${"abcdef".indexOf(letter) + 1}T00:00:00Z`, published_at: null, deploy_ssl_url: `https://${id(letter)}--shop.netlify.app`, ...extra });
function pretend({ live = "c", deploys = [deploy("a"), deploy("b"), deploy("c")], refuse = false, slow = false, down = false } = {}) {
  const calls = []; let now = id(live);
  return { calls, ask: async (path, method) => {
    calls.push(`${method} ${path}`);
    if (down) return { ok: false, status: 503, body: null };
    if (method === "POST") { if (refuse) return { ok: false, status: 422, body: null }; if (!slow) now = path.split("/deploys/")[1].split("/")[0]; return { ok: true, status: 200, body: {} }; }
    return path.includes("/deploys") ? { ok: true, status: 200, body: deploys } : { ok: true, status: 200, body: { published_deploy: { id: now } } };
  } };
}
const posts = (world) => world.calls.filter((call) => call.startsWith("POST"));

const offered = liveVersions([deploy("a"), deploy("b", { context: "deploy-preview" }), deploy("c", { state: "error" }), deploy("d", { error_message: "failed" }), deploy("e", { commit_ref: null }), { id: "../x", state: "ready", context: "production" }, null], id("e"));
check("only finished versions of the live site are offered, the newest first, the live one marked", offered.map((version) => version.id[0]).join("") === "ea" && offered[0].live && !offered[1].live && offered[0].commit === null && offered[1].commit === commit("a"));
check("a look link is only ever a Netlify address", liveVersions([deploy("a", { deploy_ssl_url: "https://evil.test/" }), deploy("b", { deploy_ssl_url: "javascript:alert(1)" })], "").every((version) => version.look === null) && offered[0].look.endsWith(".netlify.app"));
const good = pretend(); const done = await goBack(good.ask, "site-1", id("a"));
check("the wanted version goes live, and we remember where we came from", done.sure && done.version.id === id("a") && done.from.id === id("c") && posts(good).join() === `POST /sites/site-1/deploys/${id("a")}/restore`);
const wrong = pretend(); const other = await goBack(wrong.ask, "site-1", id("f"));
check("a version of another website or a preview is refused before anything is touched", Boolean(other.problem) && !other.version && posts(wrong).length === 0);
const same = pretend(); check("the version that is live already is left alone", Boolean((await goBack(same.ask, "site-1", id("c"))).problem) && posts(same).length === 0);
const down = pretend({ down: true }); check("Netlify down: says so, touches nothing", /did not answer/.test((await goBack(down.ask, "site-1", id("a"))).problem) && posts(down).length === 0 && Boolean((await readVersions(down.ask, "site-1")).problem));
check("Netlify refuses: no success is claimed", !(await goBack(pretend({ refuse: true }).ask, "site-1", id("a"))).version);
check("not confirmed yet is said honestly", (await goBack(pretend({ slow: true }).ask, "site-1", id("a"))).sure === false);

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll go-back checks passed.");
process.exit(failures ? 1 : 0);
