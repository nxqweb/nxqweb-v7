// The Shield tab: the numbers a client sees must be true. Offline: the real view rules with made-up answers from the database.
// Pinned: a check that never ran is never "good", a number that could not be read is left out (never zero), and trouble always wins over good news.
import fs from "node:fs";
import { buildShieldView, shieldFromHealth, shieldFromOverview } from "../src/lib/shieldView.ts";
import { searchPortal } from "../src/lib/portalSearch.ts";
import { quickLinksForPath } from "../src/lib/quickLinks.ts";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const read = (file) => fs.readFileSync(file, "utf8");
const now = Date.parse("2026-12-21T12:00:00Z");
const ago = (hours) => new Date(now - hours * 3600e3).toISOString();
const when = (iso) => `[${Math.round((now - Date.parse(iso)) / 3600e3)}h]`;
const view = (data) => buildShieldView(data, now, when);

const overview = (extra = {}) => ({
  since: ago(720), url: "https://shop.example", watching: true,
  stopped: [{ form: "contact", reason: "trap", tries: 3, first_at: ago(5), last_at: ago(4) }, { form: "booking", reason: "too_many", tries: 1, first_at: ago(9), last_at: ago(9) }],
  totals: { passed: 40, trap: 3, too_many: 1, failed_check: 2 }, uptime: { passed: 700, recovered: 4, failed: 2 },
  latest: { uptime_check: { ok: true, at: ago(1) }, ssl_check: { ok: true, at: ago(6) }, security_scan: { ok: true, at: ago(6), headers: { a: true, b: false } } },
  open_alerts: 0, fixed: 1, restore_points: { count: 5, latest_at: ago(20) }, domain: { name: "shop.example", automation_state: "connected", ssl_status: "active", checked_at: ago(2) }, ...extra,
});
const row = (v, key) => v.rows.find((r) => r.key === key);
const tile = (v, key) => v.tiles.find((t) => t.key === key)?.value;

{
  const v = view(shieldFromOverview(overview()));
  check("full read: headline adds up every kind of stop", v.tone === "good" && /we stopped 6 junk sends/.test(v.headline), v.headline);
  check("full read: the tiles are the real counts", tile(v, "stopped") === "6" && tile(v, "checked") === "40" && tile(v, "uptime") === "700 of 702" && tile(v, "restore") === "5");
  check("full read: the list says what happened in plain words", v.log.length === 2 && v.log[0].form === "Contact form" && v.log[0].tries === "3 tries" && v.log[1].tries === "1 try" && /hidden box/.test(v.log[0].reason));
  check("full read: a check that never ran says so", row(v, "form_test")?.tone === "waiting" && row(v, "form_test")?.status === "Not checked yet" && row(v, "backup_check")?.tone === "waiting");
  check("full read: the browser rules show how many are on", /1 of 2 are on/.test(row(v, "security_scan").detail));
  check("full read: a connected and locked domain is good", row(v, "domain").tone === "good" && row(v, "domain").label === "shop.example");
}
const with_ = (extra) => view(shieldFromOverview(overview(extra)));
check("one stop reads as one", /stopped 1 junk send\./.test(with_({ totals: { passed: 0, trap: 1, too_many: 0, failed_check: 0 } }).headline));
check("no stops is said plainly", /nothing needed stopping/.test(with_({ totals: { passed: 0, trap: 0, too_many: 0, failed_check: 0 }, stopped: [] }).headline));
{
  const quiet = { totals: { passed: 3, trap: 0, too_many: 0, failed_check: 0 }, stopped: [] };
  const all = buildShieldView(shieldFromOverview(overview(quiet)), now, (iso) => iso, true);
  check("only the contact form is claimed while the form checker is off, all forms once it is on", /on your contact form\.$/.test(with_(quiet).headline) && with_(quiet).tiles.filter((t) => /contact form/i.test(t.hint)).length === 2 && /nothing needed stopping\.$/.test(all.headline) && all.tiles.every((t) => !/contact form/i.test(t.hint)));
}
check("a site that is down beats everything else", with_({ latest: { uptime_check: { ok: false, at: ago(0) } }, open_alerts: 2 }).tone === "problem" && /did not answer/.test(with_({ latest: { uptime_check: { ok: false, at: ago(0) } } }).headline));
check("one failing check is named", /needs a look: secure lock/.test(with_({ latest: { uptime_check: { ok: true, at: ago(1) }, ssl_check: { ok: false, at: ago(1) } } }).headline));
check("an open alert is never hidden behind a good headline", with_({ open_alerts: 1 }).tone === "problem");
check("old checks are called late, not good", with_({ latest: { uptime_check: { ok: true, at: ago(4) } } }).tone === "waiting" && /running late/.test(with_({ latest: { uptime_check: { ok: true, at: ago(4) } } }).headline));
check("no first check yet is not good", with_({ latest: {} }).tone === "waiting");
{
  const v = with_({ url: null, watching: false, latest: {}, uptime: { passed: 0, recovered: 0, failed: 0 }, restore_points: { count: 0, latest_at: null }, domain: null });
  check("before the website is live: nothing is claimed about it", v.tone === "waiting" && /when your website goes live/.test(v.headline) && v.rows.length === 0 && !tile(v, "uptime") && !tile(v, "restore"));
}
for (const [state, ssl] of [["connected", "waiting_for_dns"], ["verifying", "active"], ["action_required", "unknown"]]) check(`domain ${state}/${ssl} is still being set up`, row(with_({ domain: { name: "a.example", automation_state: state, ssl_status: ssl } }), "domain").tone === "waiting");
check("an answer that is not the Shield answer is not used", [null, {}, [], "x", { totals: {} }].every((bad) => shieldFromOverview(bad) === null));

// ---- when the full read is missing or fails
{
  const health = { production_url: "https://shop.example", maintenance_status: "active", open_alerts: 0, recent_checks: [
    { task_type: "uptime_check", status: "queued", checked_at: ago(0), result: {} },
    { task_type: "uptime_check", status: "completed", checked_at: ago(1), result: { healthy: true } },
    { task_type: "uptime_check", status: "blocked", checked_at: ago(2), result: {} },
    { task_type: "security_scan", status: "completed", checked_at: ago(3), result: { healthy: false } },
  ] };
  const v = view(shieldFromHealth(health, { count: 2, latestAt: ago(3) }, { domain_name: "a.example", automation_state: "connected", ssl_status: "active" }));
  check("fallback read: the stop counts are left out, never shown as zero", v.countsOn === false && !tile(v, "stopped") && !tile(v, "checked") && !tile(v, "uptime") && !/stopp/.test(v.headline));
  check("fallback read: the newest finished check wins and a waiting one is skipped", row(v, "uptime_check").tone === "good" && row(v, "uptime_check").detail.includes("[1h]"));
  check("fallback read: a check that ran and found something is a problem", row(v, "security_scan").tone === "problem" && v.tone === "problem");
  check("fallback read: a check missing from the short list is left out, not called unchecked", !row(v, "ssl_check") && !row(v, "backup_check"));
  check("fallback read: restore points that could not be read are left out", !tile(view(shieldFromHealth(health, null, null)), "restore"));
}

// ---- wiring
const page = read("src/pages/ClientShield.tsx"), app = read("src/App.tsx"), card = read("src/components/ClientWebsiteSecurity.tsx");
check("the tab has its own address and a card on the portal home", /path === "\/client\/shield"\) return <ClientShield \/>/.test(app) && /href="\/client\/shield"/.test(card));
check("the portal cards include Shield", quickLinksForPath("/client").links.some((link) => link.href === "/client/shield"));
check("searching security, spam or hacked finds it", ["spam", "hacked", "security"].every((words) => JSON.stringify(searchPortal(words, quickLinksForPath("/client").links)).includes("/client/shield")));
check("the page tells a client who is not counted yet that the list is off, instead of showing an empty one", /!view\.countsOn \? <div className="empty-state">This list is not switched on/.test(page));
check("the page never promises more than it does (no firewall, no hacker or attack counts)", !/firewall|attacks? blocked|hack-?proof|100% (safe|secure)|threats/i.test(page + read("src/lib/shieldView.ts") + card));
check("the domain page counts the lock state the server really writes", /\["active", "ready"\]\.includes\(domain\.ssl_status\)/.test(read("src/pages/ClientDomainStatus.tsx")) && /ssl_status: "active"/.test(read("supabase/functions/reconcile-domain/index.ts")));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll Shield checks passed (offline).");
process.exit(failures ? 1 : 0);
