// The Receptionist tab beyond the call list: notes, calendar, private calendar link, summary, extra questions, spam and the stops inside a call. Offline: no database, no phone, no AI.
// The database side (draft 60) has its own test next to the draft; this file checks that the page, the webhook draft and the draft agree with each other.
import fs from "node:fs";
import { eventsFrom, calendarFile, tokenFromPath } from "../docs/drafts/functions/calendar-feed/core.ts";
import { AI_RULES, ASK_FOR, NO_HANDOFF_RULE, handleCallEnded, handleCallStarted, rulesFor } from "../docs/drafts/functions/receptionist-call-webhook/core.ts";
import { CONVERSATION_LIMITS, afterSilence, afterTurn, mayHandOff, newGuard } from "../docs/drafts/functions/receptionist-call-webhook/guard.ts";
import { pretendProvider } from "../docs/drafts/functions/receptionist-call-webhook/provider.ts";
import { rangeFor, rangeLabel, readSummary, stepRange, summaryBlocks, summaryToCsv } from "../src/lib/clientSummary.ts";
import { ASK_CHOICES, RETENTION_CHOICES, checkOptionsInput, formatPhone, outcomeLabel, paceSentence } from "../src/lib/receptionist.ts";
import { createReceptionistGateway, createSummaryGateway } from "../src/lib/receptionistSupabaseGateway.ts";
import { buildWeek, findNotes, formFromEvent, newEventForm, readEventForm, weekStart } from "../src/lib/receptionistTab.ts";

let failures = 0;
function check(name, ok) { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures += 1; }
const read = (p) => fs.readFileSync(p, "utf8");
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sql = read("docs/drafts/migrations/60_receptionist_tab.sql");

// ======== stops inside a call ========
const talk = (turns) => { const state = newGuard(); let last; for (const [who, said] of turns) { last = afterTurn(state, who, said); if (last.action === "end") return last; } return last; };
check("a caller saying the same sentence three times in a row ends the call politely, punctuation and capitals do not hide it", talk([["caller", "I want a refund now."], ["caller", "I want a refund NOW"], ["caller", "i want a refund, now!"]]).reason === "repeating");
check("the assistant repeating itself is told to ask differently, and the third time ends the call", (() => { const s = newGuard(); const a = afterTurn(s, "assistant", "Could you say that again?"); const b = afterTurn(s, "assistant", "Could you say that again?"); const c = afterTurn(s, "assistant", "could you say that again"); return a.action === "go_on" && b.action === "ask_differently" && c.reason === "repeating"; })());
check("a caller who answers yes, yes, yes is not a loop", talk([["caller", "yes"], ["caller", "Yes."], ["caller", "yes"], ["caller", "yes"]]).action === "go_on");
check("two assistants, a phone menu or a voicemail box on the line end the call at once", ["Hello, this is an AI assistant answering for Ace.", "Press one for sales.", "Please leave a message after the tone.", "I am a virtual assistant"].every((words) => talk([["caller", words]]).reason === "machine"));
check("an ordinary caller is never taken for a machine", ["I pressed the bell and nobody came", "Can I leave my number?", "Is this an assistant or a person?", "The machine in my kitchen is leaking"].every((words) => talk([["caller", words]]).action === "go_on"));
check("no conversation goes past the turn limit, whatever is said", talk(Array.from({ length: 60 }, (_, i) => [i % 2 ? "assistant" : "caller", `something new number ${i}`])).reason === "too_many_turns" && CONVERSATION_LIMITS.maxTurns === 30);
check("15 seconds of silence ends the call, 14 does not", afterSilence(15).reason === "silence" && afterSilence(14).action === "go_on");
check("one hand-off per call, and none without a number", (() => { const s = newGuard(); return !mayHandOff(newGuard(), null) && mayHandOff(s, "+15550001111") && !mayHandOff(s, "+15550001111"); })());

// ======== starting a call: spam, loops, extra questions ========
const world = (started, spam) => { const seen = []; return { seen, deps: { startCall: async () => { seen.push("start"); return started; }, blockCall: async () => {}, reserveCost: async () => { seen.push("cost"); return { allowed: true }; }, loadFacts: async () => [], noteSpam: async () => { seen.push("spam"); if (spam === "throws") throw new Error("down"); return { refuse: spam }; } } }; };
const event = { type: "call_started", providerCallId: "pc-1", dialedNumber: "+15550001111", callerNumber: "+15550002222" };
const config = { enabled: true, providerKey: "pretend", estimatedCentsPerMinute: 6 };
const good = { ok: true, allowed: true, reason: "allowed", call_id: "c", client_id: "k", handoff_number: "+15550003333", max_seconds: 60 };
check("a call marked as spam is recorded and refused before anything is spent, also when the record fails", await (async () => { for (const spam of [true, "throws"]) { const w = world(good, spam); const r = await handleCallStarted({ ...event, spamLikely: true }, w.deps, config); if (r.action !== "fixed_message" || !same(w.seen, ["spam"])) return false; } return true; })());
check("a business that switched the filter off still gets the call, and a normal call never touches the spam step", await (async () => { const a = world(good, false); const b = world(good, true); const ra = await handleCallStarted({ ...event, spamLikely: true }, a.deps, config); const rb = await handleCallStarted(event, b.deps, config); return ra.action === "answer" && rb.action === "answer" && !b.seen.includes("spam"); })());
check("only a real 'true' from the phone company counts as spam", (() => { const parse = (v) => pretendProvider.parse(JSON.stringify({ type: "call_started", call_id: "x123", dialed_number: "+1", spam_likely: v })).spamLikely; return parse(true) === true && parse("true") === false && parse(1) === false && parse(undefined) === false; })());
check("a call that came round again is answered with no hand-off number and is told so", await (async () => { const w = world({ ...good, loop_stopped: true }, true); const r = await handleCallStarted(event, w.deps, config); return r.action === "answer" && r.handoffNumber === null && r.rules.includes(NO_HANDOFF_RULE) && r.limits.maxHandoffs === 1; })());
check("the assistant never asks for card numbers, passwords or ID numbers, and unknown questions are dropped", AI_RULES.some((rule) => /Never ask for a card number/.test(rule)) && same(rulesFor(["card_number", "toString", "__proto__"], true), AI_RULES) && rulesFor(["email", "email", "address"], true).at(-1).match(/an email address/g).length === 1);
check("answers to the extra questions reach the message, cleaned, and unknown ones do not", await (async () => {
  let saved; const deps = { findCall: async () => ({ id: "c", status: "active", urgentKeywords: [] }), finishCall: async (input) => { saved = input; return { ok: true }; }, reservedCents: async () => 5, finalizeCost: async () => {} };
  const ended = pretendProvider.parse(JSON.stringify({ type: "call_ended", call_id: "x123", duration_seconds: 30, cost_cents: 3, outcome: "lead_created", collected: { reason: "Leaky tap", extra: { email: "a@b.co", address: "1 Main St\nhttps://bad.example/x", evil: "SECRET" } } }));
  await handleCallEnded(ended, deps, { providerKey: "pretend" });
  return saved.reason === "Leaky tap. Email: a@b.co. Address: 1 Main St [link removed]";
})());
const sqlAsk = [...sql.matchAll(/array\[('address'[^\]]*)\]::text\[\]/g)].map((m) => m[1].replaceAll("'", "").split(","));
check("the page, the assistant and the database share one list of extra questions", sqlAsk.length === 2 && [...sqlAsk, ASK_CHOICES.map((c) => c.key)].every((list) => same([...list].sort(), Object.keys(ASK_FOR).sort())));

// ======== the gateway and the draft agree ========
const calls = [];
const chain = (result) => new Proxy({}, { get: (_t, key) => (key === "then" ? (done) => done(result) : key === "maybeSingle" ? async () => result : () => chain(result)) });
const fake = { rpc: async (name, args = {}) => { calls.push({ name, args }); return { data: name === "client_my_calendar_link_since" ? "2026-12-25T00:00:00Z" : name === "client_new_my_calendar_link" ? "a".repeat(64) : name === "client_my_summary" ? { from: "2026-12-25", to: "2026-12-25", timezone: "UTC", website_messages: 0, calls: null, bookings: null, store: null } : name.endsWith("_calls") ? [] : { ok: true }, error: null }; },
  from: (table) => ({ select: (cols) => { calls.push({ table, cols }); return chain({ data: table === "client_calendar_events" ? [{ id: "e", title: "x", starts_at: "2026-12-25T10:00:00Z", ends_at: "2026-12-25T11:00:00Z", source: "client", blocks_booking: true }] : [], error: null }); } }) };
const gateway = createReceptionistGateway(fake, { calendarFeedUrl: "https://feed.invalid/calendar-feed" });
await gateway.load(); await gateway.saveOptions({ businessLine: "", askFor: [], minuteLimit: null, retentionDays: 90, blockSpam: true }); await gateway.markDone("c", true); await gateway.blockCaller("c", true); await gateway.notes();
await gateway.saveNote({ id: null, body: "x", pinned: false }); await gateway.deleteNote("n"); await gateway.saveEvent({ id: null, title: "", startsAtIso: "", endsAtIso: "", allDay: false, blocksBooking: true }); await gateway.deleteEvent("e");
const calendar = await gateway.calendar("2026-12-25T00:00:00Z", "2026-12-26T00:00:00Z"); const link = await gateway.calendarLink.create(); await gateway.calendarLink.end(); const since = await gateway.calendarLink.since();
await createSummaryGateway(fake, null).load("2026-12-25", "2026-12-25", "UTC");
check("every database call uses the draft's own names and arguments, and no required one is missing", calls.filter((c) => c.name && !["client_my_receptionist_usage"].includes(c.name)).every((c) => {
  const found = new RegExp(`function public\\.${c.name}\\(([^)]*)\\)`).exec(sql); if (!found) return false;
  const args = found[1].split(",").map((a) => a.trim()).filter(Boolean); const names = args.map((a) => a.split(" ")[0]);
  return Object.keys(c.args).every((k) => names.includes(k)) && args.filter((a) => !/ default /.test(a)).every((a) => a.split(" ")[0] in c.args);
}));
check("the settings the page sends are exactly the ones the database reads", (() => { const sent = Object.keys(calls.find((c) => c.name === "client_save_my_receptionist_options").args.p_options); return sent.length === 5 && sent.every((key) => sql.includes(`o ? '${key}'`) || sql.includes(`o->'${key}'`)); })());
check("a business without booking still gets its own calendar, and the private link has the shape the feed accepts", calendar.hasBooking === false && calendar.events.length === 1 && calendar.bookings.length === 0 && since !== null && tokenFromPath(new URL(link).pathname) === "a".repeat(64));
check("without the feed address the calendar link is not offered", createReceptionistGateway(fake).calendarLink === null);
check("the page offers only retention days the database takes", RETENTION_CHOICES.every((d) => d >= 30 && d <= 90) && /retention_days between 30 and 90/.test(sql));

// ======== words ========
check("a business number that equals the hand-off number is caught on the page", checkOptionsInput({ businessLine: "(555) 010-0800", handoffNumber: "+15550100800", minuteLimit: "" }).length === 1 && checkOptionsInput({ businessLine: "(555) 010-0800", handoffNumber: "+15550100900", minuteLimit: "50" }).length === 0 && checkOptionsInput({ businessLine: "abc", handoffNumber: "", minuteLimit: "0" }).length === 2);
check("phone numbers read well and calls that were not answered say why", formatPhone("+15550100101") === "(555) 010-0101" && formatPhone("+442079460958") === "+442079460958" && outcomeLabel({ status: "blocked", outcome: null, blockedReason: "spam_likely" }) === "Spam, not answered" && outcomeLabel({ status: "blocked", outcome: null, blockedReason: "something_new" }) === "Not answered");
const usage = (minutesUsed) => ({ minutesUsed, monthlyMinuteCap: 100, planMinutes: 100, callsThisMonth: 1 });
check("the guess about minutes only appears with enough to go on, and is right", paceSentence(usage(50), new Date("2026-12-10T12:00:00Z")).includes("around day 20") && /whole month/.test(paceSentence(usage(20), new Date("2026-12-10T12:00:00Z"))) && paceSentence(usage(50), new Date("2026-12-03T12:00:00Z")) === "50 minutes left this month." && /No minutes left/.test(paceSentence(usage(130), new Date("2026-12-10T12:00:00Z"))));

// ======== notes and calendar ========
const note = (id, body, pinned, updatedAt) => ({ id, body, pinned, fromCall: false, updatedAt });
check("pinned notes come first, then the newest, and search ignores capitals", same(findNotes([note("a", "Paint", false, "2026-12-01"), note("b", "paint van", true, "2026-11-01"), note("c", "Keys", false, "2026-12-09"), note("d", "PAINT", false, "2026-12-05")], "paint").map((n) => n.id), ["b", "d", "a"]));
const LA = "America/Los_Angeles"; const ms = (iso) => Date.parse(iso);
const ev = (id, from, to, more = {}) => ({ id, title: "", startsAtMs: ms(from), endsAtMs: ms(to), allDay: false, blocksBooking: true, source: "client", ...more });
const week = buildWeek({ timeZone: LA, hasBooking: true, bookings: [{ id: "b", startsAtMs: ms("2026-12-25T04:00:00Z"), endsAtMs: ms("2026-12-25T05:00:00Z"), title: "Cut", who: "Ana", waiting: false }], events: [ev("v", "2026-12-25T08:00:00Z", "2026-12-27T08:00:00Z")] }, weekStart("2026-12-24"), ms("2026-12-24T20:00:00Z"));
check("the week starts on Monday and an evening appointment stays on its own local day, not the next one", week[0].dateKey === "2026-12-21" && week.length === 7 && week[3].dateKey === "2026-12-24" && week[3].isToday && week[3].items.map((i) => i.title).join() === "Cut");
check("something that lasts two days shows on both and on no other day", same(week.map((d) => d.items.filter((i) => i.event).length), [0, 0, 0, 0, 1, 1, 0]) && week[4].items[0].time === "All day" && week[4].items[0].title === "Blocked time");
const form = (more) => readEventForm({ ...newEventForm("2026-12-25"), ...more }, LA);
check("the form is read in the business's time zone, whatever the device is set to", form({}).input.startsAtIso === "2026-12-25T17:00:00.000Z" && form({ allDay: true }).input.startsAtIso === "2026-12-25T08:00:00.000Z" && form({ allDay: true }).input.endsAtIso === "2026-12-26T08:00:00.000Z");
check("a missing hour, a backwards time and a far too long event are refused in plain words", /clocks change/.test(form({ fromDate: "2027-03-14", fromTime: "02:30", toDate: "2027-03-14", toTime: "04:00" }).problem) && /after the start/.test(form({ toTime: "08:00" }).problem) && /one year/.test(form({ toDate: "2028-12-25" }).problem) && /120 characters/.test(form({ title: "x".repeat(121) }).problem));
check("an all-day event opens again with the same last day", (() => { const input = form({ allDay: true, toDate: "2026-12-27" }).input; const back = formFromEvent(ev("e", input.startsAtIso, input.endsAtIso, { allDay: true }), LA); return back.fromDate === "2026-12-25" && back.toDate === "2026-12-27" && same(readEventForm(back, LA).input, { ...input, id: "e" }); })());

// ======== the private calendar file ========
const id = "11111111-2222-4333-8444-555555555555";
const file = calendarFile(eventsFrom([{ id, starts_at: "2026-12-25T17:00:00+00:00", ends_at: "2026-12-25T18:00:00+00:00", title: `Cut; color, wash\r\nATTENDEE:evil@x.invalid ${"é".repeat(90)}` }, { id: "x\r\nBEGIN:VALARM", starts_at: "2026-12-25T17:00:00Z", ends_at: "2026-12-25T18:00:00Z", title: "bad id" }, { id, starts_at: "nope", ends_at: "nope" }, null]), new Date("2026-12-25T00:00:00Z"));
const fileLines = file.split("\r\n");
check("the calendar file is valid: right line ends, folded lines, times in UTC, one event", file.endsWith("END:VCALENDAR\r\n") && !/[^\r]\n/.test(file) && fileLines.every((l) => Buffer.byteLength(l) <= 75) && file.includes("DTSTART:20261225T170000Z") && file.match(/BEGIN:VEVENT/g).length === 1);
check("a title or an id can never add a line of its own", !fileLines.some((l) => /^(ATTENDEE|BEGIN:VALARM)/.test(l)) && file.includes("Cut\\; color\\, wash"));
check("only an address with the exact secret shape is looked up", tokenFromPath(`/calendar-feed/${"a".repeat(63)}.ics`) === null && tokenFromPath(`/calendar-feed/${"A".repeat(64)}.ics`) === null && tokenFromPath(`/calendar-feed/${"a".repeat(64)}`) === null);
const feed = read("docs/drafts/functions/calendar-feed/index.ts");
check("the feed answers a wrong and an ended link the same way, keeps nothing in caches and says nothing about errors", /if \(result\.data === null\) return notFound\(\)/.test(feed) && /if \(!token\) return notFound\(\)/.test(feed) && /private, no-store/.test(feed) && !/console\.|error\.message/.test(feed));

// ======== the summary ========
const summary = readSummary({ from: "2026-12-19", to: "2026-12-25", timezone: LA, website_messages: 2, calls: null, bookings: { requested: 3, waiting: 1, appointments: 2 }, store: { orders: 2, totals: [{ currency: "USD", cents: 2605 }, { currency: "bad", cents: 1 }], items: [{ name: "=HYPERLINK(1)", quantity: 2 }, { quantity: 3 }] } });
check("a product the business does not have is left out, never shown as zero", same(summaryBlocks(summary).map((b) => b.key), ["store", "bookings", "website"]) && JSON.stringify(summaryBlocks(summary)).includes("$26.05"));
check("the spreadsheet file cannot run a product name as a formula", summaryToCsv(summary).includes(`"'=HYPERLINK(1)"`) && summaryToCsv(summary).startsWith("\uFEFF"));
check("an unreadable answer is an error, not a page full of zeros", (() => { try { readSummary({ ok: false }); return false; } catch { return true; } })());
check("a week is seven days, and going later stops at today", same(rangeFor("week", "2026-12-25"), { from: "2026-12-19", to: "2026-12-25" }) && stepRange("week", "2026-12-22", 1, "2026-12-25") === "2026-12-25" && stepRange("day", "2026-12-25", -1, "2026-12-25") === "2026-12-24" && rangeLabel("2026-12-25", "2026-12-25") === "Friday, December 25, 2026");

// ======== still switched off, still a draft ========
check("the summary switch is OFF (null) and its page says so", /export const summaryGateway: SummaryGateway \| null = null;/.test(read("src/lib/receptionistConfig.ts")) && /not ready for your account yet/.test(read("src/pages/ClientSummary.tsx")) && /path === "\/client\/summary"\) return <ClientSummaryRoute \/>/.test(read("src/App.tsx")));
check("draft 60 is still a draft and the calendar feed is not in the live functions", !fs.readdirSync("supabase/migrations").some((f) => /receptionist_tab/.test(f)) && !fs.existsSync("supabase/functions/calendar-feed"));
check("the draft switches nothing on", !/set enabled = true|owner_allowed = true|enabled boolean not null default true/.test(sql));

if (failures) { console.log(`\n${failures} check(s) failed.`); process.exit(1); }
console.log("\nAll receptionist tab checks passed (offline).");
