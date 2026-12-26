// The client's Receptionist tab (src/lib/receptionist.ts, receptionistSupabaseGateway.ts, pages/ClientReceptionist*.tsx, components/receptionist/). Its notes, calendar and summary: test-receptionist-tab.mjs. Offline: no database, no phone.
import fs from "node:fs";
import {
  DISCLOSURE_PREFIX, canTurnOn, checkSettingsInput, emptyReceptionistState, formatDuration, friendlyReceptionistError, greetingPreview, normalizePhone, outcomeLabel, parseKeywords, statusSentence, usageView,
} from "../src/lib/receptionist.ts";
import { capProblem, eligibleForReceptionist, maskNumber, needsAttention, perCallProblem, summarizeHealth } from "../src/lib/receptionistOwner.ts";
import { createReceptionistGateway, parseCall } from "../src/lib/receptionistSupabaseGateway.ts";

let failures = 0;
function check(name, ok) { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures += 1; }
const read = (p) => fs.readFileSync(p, "utf8");

check("US numbers are turned into +1 form, + numbers keep their digits, junk is refused",
  normalizePhone("(555) 123-4567") === "+15551234567" && normalizePhone("1 555 123 4567") === "+15551234567" && normalizePhone("+44 20 7946 0958") === "+442079460958"
  && normalizePhone("12345") === "" && normalizePhone("abc") === "" && normalizePhone("") === "" && normalizePhone("+0123456789") === "" && normalizePhone("+1234567890123456") === "");
check("urgent words are split on commas and new lines, trimmed and de-duplicated", JSON.stringify(parseKeywords(" Burst pipe, flooding\nburst  pipe ,, gas ")) === JSON.stringify(["Burst pipe", "flooding", "gas"]));
check("settings problems use the same limits as the database", checkSettingsInput({ greetingName: "Ace Plumbing", handoffNumber: "(555) 123-4567", keywords: ["gas"] }).length === 0
  && checkSettingsInput({ greetingName: "x".repeat(81), handoffNumber: "", keywords: [] }).length === 1
  && checkSettingsInput({ greetingName: "a\u0007b", handoffNumber: "", keywords: [] }).length === 1
  && checkSettingsInput({ greetingName: "", handoffNumber: "nope", keywords: [] }).length === 1
  && checkSettingsInput({ greetingName: "", handoffNumber: "", keywords: Array.from({ length: 21 }, (_, i) => `w${i}`) }).length === 1
  && checkSettingsInput({ greetingName: "", handoffNumber: "", keywords: ["y".repeat(41)] }).length === 1);

// The words shown for "hear the opening" must be the words the webhook says; the AI-and-recording line cannot drift or be dropped.
const core = read("docs/drafts/functions/receptionist-call-webhook/core.ts");
check("the opening shown on the page is word for word the webhook's opening", core.includes(`DISCLOSURE_PREFIX = "${DISCLOSURE_PREFIX}"`)
  && core.includes("return `${DISCLOSURE_PREFIX} answering for ${name}. This call may be recorded or transcribed. How can I help you today?`;")
  && greetingPreview("Ace Plumbing") === "Hello, this is an AI assistant answering for Ace Plumbing. This call may be recorded or transcribed. How can I help you today?");
check("an empty business name still gives a full opening with the AI disclosure", /^Hello, this is an AI assistant answering for this business\. This call may be recorded/.test(greetingPreview("   ")));

const base = { exists: true, ownerAllowed: true, enabled: true, greetingName: "", handoffNumber: "", urgentKeywords: [], monthlyMinuteCap: 100, perCallSeconds: 300 };
check("the usage bar is honest at 0, 79, 80 and 100 percent and over, and says so when no minutes are set",
  usageView({ minutesUsed: 0, monthlyMinuteCap: 100, callsThisMonth: 0 }).level === "ok" && usageView({ minutesUsed: 79, monthlyMinuteCap: 100, callsThisMonth: 0 }).level === "ok"
  && usageView({ minutesUsed: 80, monthlyMinuteCap: 100, callsThisMonth: 0 }).level === "warn" && usageView({ minutesUsed: 100, monthlyMinuteCap: 100, callsThisMonth: 0 }).level === "full"
  && usageView({ minutesUsed: 500, monthlyMinuteCap: 100, callsThisMonth: 0 }).percent === 100 && usageView({ minutesUsed: 5, monthlyMinuteCap: 0, callsThisMonth: 0 }).level === "unset");
check("the status sentence says the truth in each state", /not been set up/.test(statusSentence(emptyReceptionistState.settings, emptyReceptionistState.usage))
  && /waiting for your Terium team/.test(statusSentence({ ...base, ownerAllowed: false }, { minutesUsed: 0, monthlyMinuteCap: 100, callsThisMonth: 0 }))
  && /waiting for your Terium team/.test(statusSentence({ ...base, monthlyMinuteCap: 0 }, { minutesUsed: 0, monthlyMinuteCap: 0, callsThisMonth: 0 }))
  && /is off/.test(statusSentence({ ...base, enabled: false }, { minutesUsed: 0, monthlyMinuteCap: 100, callsThisMonth: 0 }))
  && /used all of this month/.test(statusSentence(base, { minutesUsed: 100, monthlyMinuteCap: 100, callsThisMonth: 3 }))
  && /is on/.test(statusSentence(base, { minutesUsed: 1, monthlyMinuteCap: 100, callsThisMonth: 1 })));
check("a client can only turn it ON when the owner allowed it and set minutes", canTurnOn(base) && !canTurnOn({ ...base, ownerAllowed: false }) && !canTurnOn({ ...base, monthlyMinuteCap: 0 }) && !canTurnOn({ ...base, exists: false }));
check("call outcomes and times read in plain words", outcomeLabel({ status: "finished", outcome: "lead_created" }) === "Took a message" && outcomeLabel({ status: "blocked", outcome: null }) === "Not answered"
  && outcomeLabel({ status: "unknown_end", outcome: null }) === "Ended unexpectedly" && outcomeLabel({ status: "active", outcome: null }) === "In progress" && formatDuration(95) === "1 min 35 sec" && formatDuration(null) === "");
check("errors are friendly and never show internal text", friendlyReceptionistError("owner_has_not_allowed_it").includes("Terium team") && !/relation|syntax|stack|rpc/i.test(friendlyReceptionistError(new Error("relation receptionist_calls does not exist"))));

// A call row from the database keeps NO caller number, digest or cost: only what the page shows.
const call = parseCall({ id: "c1", started_at: "2026-12-11T10:00:00Z", status: "finished", outcome: "lead_created", duration_seconds: 62, billed_minutes: 2, summary: "Wants a quote.", lead_id: "l1", booking_request_id: null, caller_digest: "secret", cost_cents: 12 });
check("a parsed call carries no caller digest or cost", call.hasLead && !call.hasBookingRequest && !("caller_digest" in call) && !("callerDigest" in call) && !("costCents" in call) && !JSON.stringify(call).includes("secret"));
check("an unknown status falls back safely", parseCall({ id: "x", status: "weird" }).status === "finished");

// The gateway asks for exactly the database arguments that migration 306 defines, and reads only the columns the page needs.
const sql = read("supabase/migrations/306_ai_receptionist.sql");
const signature = sql.match(/function public\.client_update_my_receptionist\(([^)]*)\)/)?.[1] ?? "";
const calls = [];
const fake = { rpc: async (name, args) => { calls.push({ name, args }); return name === "client_my_receptionist_usage" ? { data: { minutes_used: 4, monthly_minute_cap: 50, calls_this_month: 2 }, error: null } : name === "client_my_receptionist_calls" ? { data: [{ id: "c1", status: "finished", started_at: "2026-12-11T10:00:00Z", caller_digest: "secret" }], error: null } : { data: { ok: false, reason: "handoff_number_invalid" }, error: null }; },
  from: (table) => ({ select: (cols) => { calls.push({ table, cols }); const rows = table === "receptionist_settings" ? { data: { owner_allowed: true, enabled: false, greeting_name: "Ace", handoff_number: "+15551234567", urgent_keywords: ["gas"], monthly_minute_cap: 50, per_call_limit_seconds: 300 }, error: null } : { data: [], error: null };
    const chain = { maybeSingle: async () => rows, order: () => ({ limit: async () => rows }) }; return chain; } }) };
const gateway = createReceptionistGateway(fake);
const loaded = await gateway.load();
check("the gateway loads usage, settings and calls into the page's shape", loaded.usage.minutesUsed === 4 && loaded.settings.exists && loaded.settings.greetingName === "Ace" && loaded.calls.length === 1);
const saved = await gateway.save({ enabled: null, greetingName: "Ace", handoffNumber: "+1", urgentKeywords: ["gas"] });
const saveCall = calls.find((c) => c.name === "client_update_my_receptionist");
check("the save call uses the database function's own argument names and surfaces a refusal reason", !!saveCall && Object.keys(saveCall.args).every((k) => signature.includes(`${k} `)) && !saved.ok && saved.reason === "handoff_number_invalid");
const selected = calls.filter((c) => c.cols).map((c) => c.cols).join(",");
check("the gateway never asks for caller digests or costs", !/caller_digest|cost_cents|provider_call_id/.test(selected));

// The page is hidden until migration 306 is applied, and the route exists so the day it is switched on there is nothing else to wire.
check("the one switch is OFF (null) while draft 60 is not applied", /export const receptionistGateway: ReceptionistGateway \| null = null;/.test(read("src/lib/receptionistConfig.ts")));
check("no portal link or quick link points at the page while it is hidden", !/client\/receptionist/.test(read("src/lib/quickLinks.ts")) && !/client\/receptionist/.test(read("src/pages/ClientPortal.tsx")));
check("the route is registered in App.tsx", /path === "\/client\/receptionist"\) return <ClientReceptionistRoute \/>/.test(read("src/App.tsx")));
const page = ["src/pages/ClientReceptionist.tsx", ...fs.readdirSync("src/components/receptionist").map((f) => `src/components/receptionist/${f}`)].map(read).join("\n");
check("the page never places a call, fetches a provider, or shows a price", !/fetch\(|tel:|XMLHttpRequest|\$\d/.test(page) && /does not place a call/.test(page));
check("turning it OFF is never blocked by the owner's permission, only turning it ON", /disabled=\{busy \|\| \(!settings\.enabled && !canTurnOn\(settings\)\)\}/.test(page));
check("the page says it is an AI and that calls may be recorded", /says right away that it is an AI/.test(page) && /recorded or transcribed/.test(page));

// ---- Owner side ----
const now = new Date("2026-12-11T15:00:00Z");
const oc = (o) => ({ clientId: "a", status: "finished", outcome: "lead_created", startedAt: "2026-12-11T10:00:00Z", billedMinutes: 1, ...o });
const health = summarizeHealth([oc({}), oc({ startedAt: "2026-12-02T10:00:00Z" }), oc({ startedAt: "2026-11-30T23:59:00Z" }), oc({ status: "blocked", outcome: null }), oc({ status: "unknown_end", outcome: null }), oc({ outcome: "error" }), oc({ status: "active", outcome: null })],
  [{ clientId: "a", month: "2026-12-01", minutesBilled: 3 }, { clientId: "b", month: "2026-12-01", minutesBilled: 4 }, { clientId: "a", month: "2026-11-01", minutesBilled: 99 }], now);
check("health counts today, this month, blocked, failed, unexpected ends and only this month's minutes", health.callsToday === 5 && health.callsThisMonth === 6 && health.minutesThisMonth === 7 && health.blocked === 1 && health.failed === 1 && health.unknownEnd === 1 && health.stillActive === 1);
check("a stuck call is called out, with the reason its cost is still held", needsAttention(health).length === 2 && /still held/.test(needsAttention(health)[0]) && needsAttention({ ...health, unknownEnd: 0, failed: 0 }).length === 0);
check("test clients and denied, archived or dormant clients are not offered", !eligibleForReceptionist({ status: "active", qaOnly: true }) && !eligibleForReceptionist({ status: "denied", qaOnly: false }) && !eligibleForReceptionist({ status: "archived", qaOnly: false }) && !eligibleForReceptionist({ status: "dormant", qaOnly: false }) && eligibleForReceptionist({ status: "active", qaOnly: false }));
check("limits match the database (minutes up to 100000; seconds 30 to 1800) and numbers show only the last four digits", capProblem("120") === "" && capProblem("100001") !== "" && capProblem("12.5") !== "" && capProblem("") !== "" && perCallProblem("29") !== "" && perCallProblem("30") === "" && perCallProblem("1800") === "" && perCallProblem("1801") !== "" && maskNumber("+15551234567") === "ending 4567" && !maskNumber("+15551234567").includes("555"));
const owner = read("src/pages/OwnerReceptionist.tsx");
check("the owner page is routed behind the owner guard and not linked from the owner portal yet", /path === "\/owner\/receptionist"\) return <OwnerProtectedRoute><OwnerReceptionist \/><\/OwnerProtectedRoute>/.test(read("src/App.tsx")) && !/owner\/receptionist/.test(read("src/pages/OwnerPortal.tsx")));
check("the owner page never reads caller digests or costs, and the master switch OFF asks nothing but ON is the owner's own click", !/caller_digest|cost_cents|provider_call_id/.test(owner) && /window\.confirm\("Turn the receptionist OFF for every client\?"\)/.test(owner));
const ownerFns = ["owner_set_receptionist_global", "owner_set_receptionist_client", "owner_set_receptionist_number"];
check("every database function the owner page calls exists in migration 306 for signed-in users", ownerFns.every((fn) => owner.includes(fn) && new RegExp(`grant execute on function public\\.${fn}\\(`).test(sql)));

if (failures) { console.log(`\n${failures} check(s) failed.`); process.exit(1); }
console.log("\nAll receptionist portal checks passed.");
