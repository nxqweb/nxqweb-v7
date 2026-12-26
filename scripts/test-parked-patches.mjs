// Offline test: parked screen patches (docs/drafts/patches). A patch holds finished screens that call database functions which exist
// only in a draft migration. Two things must stay true until the owner approves the draft:
//   1. no page in src/ calls one of those functions (the standing rule: source only calls functions a real migration defines), and
//   2. the patch still applies cleanly to the current pages, so it is ready on the day it is needed instead of found broken.
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const read = (file) => fs.readFileSync(file, "utf8");
const srcFiles = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? srcFiles(`${dir}/${e.name}`) : /\.tsx?$/.test(e.name) ? [`${dir}/${e.name}`] : []);

// patch file -> the draft it waits for, and the word in a real migration's file name that means the draft was promoted.
// edgeFunction: the patch calls no database function itself, only this signed-in edge function, which is still a draft too.
// orderingOnly: the patch calls only functions a real migration already defines; it waits for the draft because the draft's backfill must exist first.
// Patches 30, 31 and 32 were applied to src/ on 2026-12-21 (migrations 317 to 319 are live on staging); their files moved to
// docs/drafts/patches/applied/ (kept, not deleted) and the checks below still read them as the reference for what the screens may do.
// Patch 35 was applied on 2026-12-21 together with the promotion of draft 35 to migration 321; its file moved to docs/drafts/patches/applied/.
const parked = [
  { patch: "39_report_customer_value.patch", draft: "39_report_customer_value.sql", promotedName: /_report_customer_value\.sql$/ },
  { patch: "43_review_asks.patch", draft: "43_review_asks_after_bookings.sql", promotedName: /_review_asks_after_bookings\.sql$/ },
  { patch: "44_business_facts.patch", draft: "44_business_facts.sql", promotedName: /_business_facts\.sql$/ },
  { patch: "45_google_connection.patch", draft: "45_google_business_connection.sql", promotedName: /_google_business_connection\.sql$/, edgeFunction: "google-business" },
  { patch: "46_booking_page_look.patch", draft: "46_booking_page_look.sql", promotedName: /_booking_page_look\.sql$/ },
];

// Parked patches are applied one after another in number order (they touch the same files), so each one is checked on top of the ones before it, in a scratch copy of only the files they touch.
const orderedResults = new Map();
function checkInOrder() {
  const names = fs.readdirSync("docs/drafts/patches").filter((f) => f.endsWith(".patch")).sort();
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "nxq-patch-order-"));
  const touched = new Set(names.flatMap((n) => [...read(`docs/drafts/patches/${n}`).matchAll(/^diff --git a\/(\S+) b\//gm)].map((m) => m[1])));
  for (const f of touched) if (fs.existsSync(f)) { const to = path.join(scratch, f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(f, to); }
  for (const n of names) {
    const r = spawnSync("git", ["apply", path.resolve(`docs/drafts/patches/${n}`)], { cwd: scratch, encoding: "utf8" });
    orderedResults.set(n, { ok: r.status === 0, detail: (r.stderr || "").split("\n")[0] });
  }
  fs.rmSync(scratch, { recursive: true, force: true });
}
checkInOrder();

const onDisk = fs.readdirSync("docs/drafts/patches").filter((f) => f.endsWith(".patch")).sort();
check("every patch in the folder is listed here (so each one is guarded)", JSON.stringify(onDisk) === JSON.stringify(parked.map((p) => p.patch).sort()), onDisk.join(","));
const realMigrations = fs.readdirSync("supabase/migrations");
const realSql = realMigrations.filter((f) => f.endsWith(".sql")).map((f) => read(`supabase/migrations/${f}`)).join("\n");
const sources = srcFiles("src").map((f) => [f, read(f)]);

for (const { patch, draft, promotedName, orderingOnly, edgeFunction } of parked) {
  const promoted = realMigrations.some((f) => promotedName.test(f));
  if (promoted) { check(`${patch}: its draft is now a real migration (apply the patch, then delete it and this entry)`, true); continue; }
  const draftSql = read(`docs/drafts/migrations/${draft}`);
  if (edgeFunction) {
    const text = read(`docs/drafts/patches/${patch}`);
    check(`${patch}: it calls only the ${edgeFunction} function, which is still a draft that no page calls`, text.includes(`functions.invoke("${edgeFunction}"`) && !/\.rpc\(/.test(text) && draftSql.length > 0 && !fs.existsSync(`supabase/functions/${edgeFunction}`) && !sources.some(([, source]) => source.includes(`invoke("${edgeFunction}"`)));
    check(`${patch}: still applies cleanly to the current pages (after the patches before it)`, orderedResults.get(patch)?.ok === true, orderedResults.get(patch)?.detail);
    continue;
  }
  if (orderingOnly) {
    const calls = [...read(`docs/drafts/patches/${patch}`).matchAll(/^\+.*\.rpc\("(\w+)"/gm)].map((m) => m[1]);
    check(`${patch}: it calls only functions a real migration defines (it waits for the draft's backfill, not for new functions)`, calls.every((name) => new RegExp(`function\\s+public\\.${name}\\s*\\(`).test(realSql)), calls.join(","));
    check(`${patch}: the draft it waits for exists`, draftSql.length > 0);
    if (/members/.test(patch)) check(`${patch}: it adds the Members card rule (the card needs the Membership product) and widens the one read`, /^\+.*members: Boolean\(ownerMembershipGateway\) && showsProduct\(products, "membership"\)/m.test(read(`docs/drafts/patches/${patch}`)) && /^\+.*\(!ownerBookingGateway && !ownerMembershipGateway\)/m.test(read(`docs/drafts/patches/${patch}`)));
    check(`${patch}: still applies cleanly to the current pages (after the patches before it)`, orderedResults.get(patch)?.ok === true, orderedResults.get(patch)?.detail);
    continue;
  }
  const draftOnly = [...draftSql.matchAll(/create or replace function public\.(\w+)/g)].map((m) => m[1]).filter((name) => !new RegExp(`function\\s+public\\.${name}\\s*\\(`).test(realSql));
  check(`${patch}: its draft defines functions that no real migration has yet`, draftOnly.length > 0, draft);
  const callers = sources.filter(([, text]) => draftOnly.some((name) => text.includes(`"${name}"`))).map(([file]) => file);
  check(`${patch}: no page calls a draft-only function yet`, callers.length === 0, callers.join(","));
  const patchText = read(`docs/drafts/patches/${patch}`);
  check(`${patch}: the patch is what adds those calls`, draftOnly.some((name) => patchText.includes(`"${name}"`)));
  check(`${patch}: still applies cleanly to the current pages (after the patches before it)`, orderedResults.get(patch)?.ok === true, orderedResults.get(patch)?.detail);
}

// Patch 28 (owner field "People at the same time") is now LIVE source (draft 28 became migration 315 on 2026-12-16): what the card may and may not do.
{
  const component = read("src/components/BookingParallelSlots.tsx");
  const lib = read("src/lib/bookingParallel.ts");
  const added = `${component}\n${lib}`;
  const rpcs = [...added.matchAll(/\.rpc\("(\w+)"/g)].map((m) => m[1]).sort();
  check("patch 28 (live): the card talks only to the two owner functions (read and set the number)", JSON.stringify(rpcs) === JSON.stringify(["get_my_booking_parallel_slots", "set_my_booking_parallel_slots"]), rpcs.join(","));
  check("patch 28: no direct table access, no raw HTML, no secret or provider call", !/\.from\(/.test(added) && !/dangerouslySetInnerHTML|innerHTML/.test(added) && !/fetch\(|functions\.invoke|Deno\.env|SECRET|TOKEN/i.test(added));
  check("patch 28: the number is checked as a whole number from 1 to 200 before saving", /\^\\d\{1,3\}\$/.test(lib) && /n >= parallelSlotsMin && n <= parallelSlotsMax/.test(lib) && /parseParallelSlots\(value\)/.test(component) && /if \(n === null\)/.test(component));
  check("patch 28: the lowering refusal and the range refusal have plain-words messages", /Cancel or move them first, then lower the number/.test(lib) && /Choose a number from 1 to \$\{range\[1\]\}/.test(lib));
  check("patch 28: the card shows only when the gateway offers it (optional field, the screen works without it)", /parallel\?: ParallelSlotsApi;/.test(read("src/lib/bookingGateway.ts")) && /\{gateway\.parallel \? <BookingParallelSlots api=\{gateway\.parallel\} \/> : null\}/.test(read("src/pages/ClientBooking.tsx")));
  check("patch 28: the card cannot be saved while loading or saving", /disabled=\{saved === null \|\| busy\}/.test(component));
  const sql = read("supabase/migrations/315_booking_parallel_slots.sql");
  check("patch 28: the two functions the card calls exist in migration 315", /function public\.get_my_booking_parallel_slots\(/.test(sql) && /function public\.set_my_booking_parallel_slots\(/.test(sql));
}

// Patch 30 (owner card "Your people", booking staff list): what the parked screen may and may not do.
{
  const patchFile = "docs/drafts/patches/applied/30_booking_staff_card.patch";
  const added = read(patchFile).split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++")).join("\n");
  const rpcs = [...new Set([...added.matchAll(/\.rpc\("(\w+)"/g)].map((m) => m[1]))].sort();
  check("patch 30: the screen talks only to the four owner staff functions", JSON.stringify(rpcs) === JSON.stringify(["add_my_booking_staff", "get_my_booking_staff", "rename_my_booking_staff", "set_my_booking_staff_status"]), rpcs.join(","));
  check("patch 30: no direct table access, no raw HTML, no secret or provider call", !/\.from\(/.test(added) && !/dangerouslySetInnerHTML|innerHTML/.test(added) && !/fetch\(|functions\.invoke|Deno\.env/.test(added));
  check("patch 30: names are cleaned to 2 to 60 characters before saving", /cleanStaffName\(name\)/.test(added) && /cleanStaffName\(editing\.value\)/.test(added));
  check("patch 30: buttons are off while loading or saving", /disabled=\{people === null \|\| busy\}/.test(added));
  check("patch 30: the card shows only when the gateway offers it", /staff\?: StaffApi;/.test(added) && /\{gateway\.staff \? <BookingStaffList api=\{gateway\.staff\} \/> : null\}/.test(added));
  check("patch 30 (live, with 32): the card now says visitors can pick a person, since patch 32 shipped the picker", /Visitors can pick one of the active people/.test(read("src/components/BookingStaffList.tsx")) && !/Visitors cannot pick a person yet/.test(read("src/components/BookingStaffList.tsx")));
  const draft30 = read("supabase/migrations/317_booking_staff_list.sql");
  check("patch 30: the four functions it calls exist in migration 317", ["get_my_booking_staff", "add_my_booking_staff", "rename_my_booking_staff", "set_my_booking_staff_status"].every((f) => new RegExp(`function public\\.${f}\\(`).test(draft30)));
}

// Patch 39 ("What is one job or customer usually worth?" on the Reports page): what the parked screen may and may not do.
if (fs.existsSync("docs/drafts/patches/39_report_customer_value.patch")) {
  const added = read("docs/drafts/patches/39_report_customer_value.patch").split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++")).join("\n");
  const rpcs = [...new Set([...added.matchAll(/\.rpc\("(\w+)"/g)].map((m) => m[1]))].sort();
  check("patch 39: the screen talks only to the client's own two report-setting functions", JSON.stringify(rpcs) === JSON.stringify(["get_my_report_settings", "save_my_report_settings"]), rpcs.join(","));
  check("patch 39: no direct table access, no raw HTML, no secret or provider call", !/\.from\(/.test(added) && !/dangerouslySetInnerHTML|innerHTML/.test(added) && !/fetch\(|functions\.invoke|Deno\.env/.test(added));
  check("patch 39: the amount is checked before saving, and the box stays hidden when the saved number could not be read", /parseCustomerValue\(value\)/.test(added) && /if \(cents === undefined\)/.test(added) && /customerValue!==undefined\?<ReportCustomerValue/.test(added) && /v\.error\?undefined/.test(added));
  check("patch 39: the money is always labeled as an estimate", /Estimate: \{value\.estimate\.amount\}/.test(added));
}

// Patch 43 ("Who to ask" on the Reviews page): what the parked connection may and may not do.
if (fs.existsSync("docs/drafts/patches/43_review_asks.patch")) {
  const added = read("docs/drafts/patches/43_review_asks.patch").split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++")).join("\n");
  const rpcs = [...new Set([...added.matchAll(/\.rpc\("(\w+)"/g)].map((m) => m[1]))].sort();
  const sql43 = read("docs/drafts/migrations/43_review_asks_after_bookings.sql");
  check("patch 43: it talks only to the client's own two review-ask functions, with the argument names the SQL defines", JSON.stringify(rpcs) === JSON.stringify(["list_my_review_asks", "mark_my_review_ask"]) && ["appointment_uuid", "outcome_value", "channel_value", "reason_value"].every((a) => added.includes(`${a}:`) && sql43.includes(`${a} `)), rpcs.join(","));
  check("patch 43: no direct table access, no raw HTML, no secret or provider call", !/\.from\(/.test(added) && !/dangerouslySetInnerHTML|innerHTML/.test(added) && !/fetch\(|functions\.invoke|Deno\.env/.test(added));
}

// Patches 44 (business details) and 45 (Google connection): what the parked connections may and may not do.
for (const [file, allowed] of [["44_business_facts.patch", ["get_my_business_facts", "save_my_business_facts"]], ["45_google_connection.patch", []]]) {
  if (!fs.existsSync(`docs/drafts/patches/${file}`)) continue;
  const added = read(`docs/drafts/patches/${file}`).split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++")).join("\n");
  const rpcs = [...new Set([...added.matchAll(/\.rpc\("(\w+)"/g)].map((m) => m[1]))].sort();
  check(`${file}: it calls only the database functions it should`, JSON.stringify(rpcs) === JSON.stringify(allowed), rpcs.join(","));
  check(`${file}: no raw HTML, no direct provider call, no secret`, !/dangerouslySetInnerHTML|innerHTML/.test(added) && !/fetch\(|Deno\.env|googleapis/.test(added));
}
if (fs.existsSync("docs/drafts/patches/44_business_facts.patch")) {
  const added = read("docs/drafts/patches/44_business_facts.patch");
  check("patch 44: the website builder reads the details of the job's own client, and an unreadable answer leaves the site as before", /from\("client_business_facts"\)[^\n]*\.eq\("client_id", job\.client_id\)\.maybeSingle\(\)/.test(added) && /business_facts: businessFacts\.error \? null : businessFacts\.data/.test(added));
}

// Patch 40 (the real counts on the Shield tab) is LIVE source now (migration 326): what the read may and may not do.
{
  const added = read("docs/drafts/patches/applied/40_shield_counts.patch").split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++")).join("\n");
  const rpcs = [...new Set([...added.matchAll(/\.rpc\("(\w+)"/g)].map((m) => m[1]))];
  const live = read("src/lib/shieldGateway.ts");
  check("patch 40: it adds only the client's own Shield read", JSON.stringify(rpcs) === JSON.stringify(["get_my_shield"]), rpcs.join(","));
  check("patch 40: no direct table access, no secret or provider call", !/\.from\(/.test(added) && !/fetch\(|functions\.invoke|Deno\.env/.test(added));
  check("patch 40 (live): a missing or failed read falls back to what the portal could always read", /overview\.error \? null : shieldFromOverview\(overview\.data\)/.test(live) && /if \(full\) return/.test(live) && live.indexOf('"get_my_shield"') < live.indexOf('"current_client_operational_health"'));
  check("patch 40: the function it calls exists in migration 326, for signed-in clients only", /function public\.get_my_shield\(\)/.test(read("supabase/migrations/326_shield_overview.sql")) && /revoke all on function public\.get_my_shield\(\) from public, anon;/.test(read("supabase/migrations/326_shield_overview.sql")));
}

// Patch 31 (visitor "Check or cancel your request" on the public booking page): what the parked screen may and may not do.
{
  const patchFile = "docs/drafts/patches/applied/31_booking_manage_card.patch";
  const added = read(patchFile).split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++")).join("\n");
  const rpcs = [...new Set([...added.matchAll(/\.rpc\("(\w+)"/g)].map((m) => m[1]))].sort();
  check("patch 31: the screen talks only to the two public manage functions", JSON.stringify(rpcs) === JSON.stringify(["cancel_my_public_booking", "lookup_my_public_booking"]), rpcs.join(","));
  check("patch 31: no direct table access, no raw HTML, no secret or provider call", !/\.from\(/.test(added) && !/dangerouslySetInnerHTML|innerHTML/.test(added) && !/fetch\(|functions\.invoke|Deno\.env/.test(added));
  check("patch 31: the visitor must confirm before cancelling", /if \(!c \|\| !e \|\| !window\.confirm\("Cancel this request/.test(added));
  check("patch 31: code and email are cleaned before any call", /cleanBookingCode\(code\)/.test(added) && /cleanBookingEmail\(email\)/.test(added));
  check("patch 31: the cancel button shows only when the server says it can be cancelled", /result\.canCancel \?/.test(added));
  check("patch 31: a not-found lookup shows one fixed sentence", /friendlyManageError\("could not find that booking"\)/.test(added));
  check("patch 31: the screen shows only when the gateway offers it", /manage\?: ManageApi;/.test(added) && /\{gateway\?\.manage \? <BookingManage api=\{gateway\.manage\} slug=\{slug\} \/> : null\}/.test(added));
  check("patch 31: it does not claim the business was messaged", !/was (emailed|notified|messaged)/i.test(added) && /The business was not messaged/.test(added));
  const draft31 = read("supabase/migrations/318_manage_my_booking.sql");
  check("patch 31: the two functions it calls exist in migration 318", ["lookup_my_public_booking", "cancel_my_public_booking"].every((f) => new RegExp(`function public\\.${f}\\(`).test(draft31)));
}

// Patch 32 (visitor picks a person on the public booking page): what the parked screen may and may not do.
{
  const added = read("docs/drafts/patches/applied/32_booking_pick_a_person.patch").split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++")).join("\n");
  const rpcs = [...new Set([...added.matchAll(/\.rpc\("(\w+)"/g)].map((m) => m[1]))].sort();
  check("patch 32: it calls only the two existing public functions plus the person list, the person submit and the public people list", JSON.stringify(rpcs) === JSON.stringify(["get_public_booking_slots", "get_public_booking_slots_for_person", "get_public_booking_staff", "submit_public_booking_request", "submit_public_booking_request_for_person"]), rpcs.join(","));
  check("patch 32: no direct table access, no raw HTML, no secret or provider call", !/\.from\(/.test(added) && !/dangerouslySetInnerHTML|innerHTML/.test(added) && !/fetch\(|functions\.invoke|Deno\.env/.test(added));
  check("patch 32: the person list is optional and a failed read leaves the page as it was (anyone)", /void gateway\.people\?\.\(slug\)\.then\(\(list\) => \{ if \(alive\) setPeople\(list\); \}, \(\) => undefined\)/.test(added));
  check("patch 32: a stale pick can never be sent (the key is checked against the list)", /const staffKey = chosenPersonKey\(picked, people\);/.test(added) && /\.\.\.\(staffKey \? \{ staffKey \} : \{\}\)/.test(added));
  check("patch 32: choosing a person clears the picked time and starts a new request key", /function pickPerson\(key: string\) \{ touch\(\);[^\n]*setStartIso\(""\)/.test(added));
  check("patch 32: the free times are read again for the chosen person", /\[gateway, slug, serviceKey, staffKey, daySignature, freeTick\]/.test(added) && /staffKey \|\| undefined/.test(added));
  check("patch 32: the picker only shows when there is at least one person, and starts on Anyone", /people\.length > 0 \?/.test(added) && /<option value="">Anyone<\/option>/.test(added));
  const sql = read("supabase/migrations/319_booking_pick_a_person.sql") + read("supabase/migrations/317_booking_staff_list.sql");
  check("patch 32: the three functions it calls exist in migrations 317 and 319", ["get_public_booking_slots_for_person", "submit_public_booking_request_for_person", "get_public_booking_staff"].every((f) => new RegExp(`function public\\.${f}\\(`).test(sql)));
  const argNames = (name) => [...(sql.match(new RegExp(`function public\\.${name}\\(([^)]*)\\)`))?.[1] ?? "").matchAll(/\b(p_\w+|\w+_value)\b/g)].map((m) => m[1]);
  check("patch 32: the argument names it sends are the ones the SQL defines", ["p_slug", "p_service_key", "p_date_from", "p_date_to", "p_staff_key"].every((a) => argNames("get_public_booking_slots_for_person").includes(a) && added.includes(a)) && ["slug_value", "service_key_value", "requested_start_value", "staff_key_value", "contact_name_value", "idempotency_key_value", "website_value"].every((a) => argNames("submit_public_booking_request_for_person").includes(a)) && argNames("get_public_booking_staff").includes("p_slug"));
}

// Patch 35 (setup sheet saved to the account, audit P0) is LIVE source now (migration 321): what the screen may and may not do.
{
  check("patch 35 (live): the portal uses the account draft", /import \{ loadServerDraft, saveServerDraft \} from "\.\.\/lib\/setupDraftServer"/.test(read("src/pages/ClientPortal.tsx")) && fs.existsSync("src/lib/setupDraftServer.ts"));
  const added = read("docs/drafts/patches/applied/35_setup_draft_server_save.patch").split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++")).join("\n");
  const rpcs = [...new Set([...added.matchAll(/\.rpc\("(\w+)"/g)].map((m) => m[1]))].sort();
  check("patch 35: it talks only to the two setup draft functions", JSON.stringify(rpcs) === JSON.stringify(["get_my_setup_draft", "save_my_setup_draft"]), rpcs.join(","));
  check("patch 35: no direct table access, no raw HTML, no secret or provider call", !/\.from\(/.test(added) && !/dangerouslySetInnerHTML|innerHTML/.test(added) && !/fetch\(|functions\.invoke|Deno\.env/.test(added));
  check("patch 35: what is sent goes through the same cleaner as the device draft (no signature, no agreement)", /p_draft: JSON\.parse\(serializeDraft\(draft\)\)/.test(added) && !/typedSignature|agreementAccepted/.test(added));
  check("patch 35: a server draft that arrives late never overwrites typing, and only a newer one is used", /if \(typedSinceLoad\.current\) return;/.test(added) && /pickNewerDraft\(\{ local: draft, localAt, server: server\.draft, serverAt: server\.savedAt \}\) !== "server"/.test(added));
  check("patch 35: the account copy is cleared after the sheet is sent", /saveServerDraft\(supabase, \{\}\)/.test(added));
  check("patch 35: a failed save says plainly it is kept on this device only", /Saved on this device only for now/.test(added));
  const sql = read("supabase/migrations/321_setup_draft_and_plan_lock.sql");
  check("patch 35: the draft strips the signature and agreement on the server too, caps the size, and keeps the table private", /p_draft - 'typedSignature' - 'agreementAccepted'/.test(sql) && /octet_length\(clean::text\) > 65536/.test(sql) && /revoke all on table public\.client_setup_drafts from public, anon, authenticated;/.test(sql));
  check("patch 35: the draft also locks the plan on the setup submit", /client_row\.product_tier_id<>tier_row\.id then\s+raise exception 'Your plan cannot be changed from the setup form/.test(sql));
}

// Patches 30 to 32 are LIVE source now: the screens are wired into the pages.
check("patches 30-32 (live): the owner page shows the people card", /\{gateway\.staff \? <BookingStaffList api=\{gateway\.staff\} \/> : null\}/.test(read("src/pages/ClientBooking.tsx")));
check("patches 30-32 (live): the public page shows the check-or-cancel card", /<BookingManage api=\{gateway\.manage\} slug=\{slug\}( prefill=\{checkNow\})? \/>/.test(read("src/pages/PublicBooking.tsx")));
check("patches 30-32 (live): the public page offers the person picker", /<option value="">Anyone<\/option>/.test(read("src/pages/PublicBooking.tsx")));

// Patch 16 (owner card for blocked redesign requests, finding F13) is now LIVE source (migration 303 and the card were adopted 2026-12-04): what the card may and may not do.
const cardPath = "src/components/OwnerRedesignRequests.tsx";
const cardPatch = fs.existsSync(cardPath) ? read(cardPath) : "";
check("patch 16 (live): the owner card component exists", Boolean(cardPatch));
if (cardPatch) {
  const added = cardPatch;
  const rpcs = [...added.matchAll(/\.rpc\("(\w+)"/g)].map((m) => m[1]).sort();
  check("patch 16: the card talks only to the two owner functions (list and approve)", JSON.stringify(rpcs) === JSON.stringify(["owner_approve_redesign_rebuild", "owner_list_blocked_redesign_requests"]), rpcs.join(","));
  check("patch 16: no direct table access, no raw HTML, no secret or provider call", !/\.from\(/.test(added) && !/dangerouslySetInnerHTML|innerHTML/.test(added) && !/fetch\(|functions\.invoke|Deno\.env|SECRET|TOKEN/i.test(added));
  check("patch 16: the owner is asked to confirm before a rebuild starts", /window\.confirm\(/.test(added) && /if \(!window\.confirm/.test(added));
  check("patch 16: the button is off when the client is not ready or a build is already running", /disabled=\{Boolean\(busyId\) \|\| !item\.client_ready \|\| item\.build_running\}/.test(added));
  check("patch 16: the owner page shows the card", /<OwnerRedesignRequests \/>/.test(read("src/pages/OwnerExceptionCenter.tsx")));
  check("patch 16: the two owner functions exist in a real migration", /function public\.owner_list_blocked_redesign_requests/.test(read("supabase/migrations/303_owner_redesign_rebuild.sql")) && /function public\.owner_approve_redesign_rebuild/.test(read("supabase/migrations/303_owner_redesign_rebuild.sql")));
}

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll parked patch checks passed (offline).");
process.exit(failures ? 1 : 0);
