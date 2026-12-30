// Offline test: connecting a business's own calendar (draft at docs/drafts/functions/calendar-connect, database part in draft 84). Made-up calendar files and a PRETEND Google:
// no network, no account, no key. Proves our side only. What the real calendars do is for the first real try (README.md in that folder).
import fs from "node:fs";
import ICAL from "ical.js";
import { busyFromFile, merge } from "../docs/drafts/functions/calendar-connect/busy.ts";
import { AGREED_VERSION, handle, lookAgain, sha256 } from "../docs/drafts/functions/calendar-connect/core.ts";
import * as google from "../docs/drafts/functions/calendar-connect/google.ts";
import { mayFollow, readLink } from "../docs/drafts/functions/calendar-connect/links.ts";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ======== links: only real calendar addresses, ever ========
const GOOGLE = "https://calendar.google.com/calendar/ical/shop%40example.com/private-0123456789abcdef/basic.ics";
const APPLE = "webcal://p52-caldav.icloud.com/published/2/MTIzNDU2Nzg5MDEyMzQ1Ng_abc-DEF";
const OUTLOOK = "https://outlook.office365.com/owa/calendar/0a1b@example.com/9f8e/calendar.ics";
check("the private links of Google, Apple and Outlook are known, and webcal becomes https", readLink(GOOGLE).source === "google" && readLink(APPLE).source === "apple" && readLink(APPLE).url.startsWith("https://p52-") && readLink(` ${OUTLOOK} `).source === "outlook" && readLink("https://outlook.live.com/owa/calendar/1/2/cid-3/calendar.ics").source === "outlook");
check("nothing else is ever opened: own servers, plain numbers, look-alikes, ports, logins, tricks in the path", ["http://127.0.0.1/a.ics", "https://169.254.169.254/latest/meta-data", "https://calendar.google.com.evil.test/calendar/ical/a/private-1/basic.ics", "https://evil.test/calendar.google.com/calendar/ical/a/private-1/basic.ics",
  "https://calendar.google.com:8443/calendar/ical/a/private-1/basic.ics", "https://user:pw@calendar.google.com/calendar/ical/a/private-1/basic.ics", "file:///etc/passwd", "https://outlook.office365.com/owa/calendar/..%2f..%2fapi/x.ics", "https://p1-caldav.icloud.com.evil.test/published/2/abc", "javascript:alert(1)", "x".repeat(3000), 7, null, "https://localhost/published/2/a"]
  .every((link) => readLink(link).ok === false));
check("the mistakes people make get their own help", readLink("https://calendar.google.com/calendar/u/0/r").reason === "link_is_web_page" && readLink("https://outlook.live.com/owa/calendar/1/2/calendar.html").reason === "link_is_web_page" && readLink("https://calendar.google.com/calendar/ical/shop%40example.com/public/basic.ics").reason === "link_is_public" && readLink("").reason === "link_missing");
check("a redirect is followed only to the same kind of calendar", mayFollow("apple", readLink(APPLE).url, "https://p99-caldav.icloud.com/published/2/abc") !== null && [["apple", GOOGLE], ["apple", "http://10.0.0.1/"], ["apple", "/admin"], ["apple", null]].every(([s, to]) => mayFollow(s, readLink(APPLE).url, to) === null));

// ======== calendar files ========
const range = { from: Date.parse("2027-03-01T00:00:00Z"), to: Date.parse("2027-04-01T00:00:00Z") };
const file = (...events) => ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//made up//EN", "X-WR-TIMEZONE:America/Los_Angeles", ...events.flatMap((lines, i) => ["BEGIN:VEVENT", ...(lines.some((l) => l.startsWith("UID")) ? [] : [`UID:e${i}`]), "SUMMARY:Secret meeting with Dana", ...lines, "END:VEVENT"]), "END:VCALENDAR"].join("\r\n");
const busy = (...events) => busyFromFile(ICAL, file(...events), range, "UTC");
const at = (rows) => rows.map((r) => `${r.s.slice(5, 16)}>${r.e.slice(5, 16)}`).join(" ");
check("a plain meeting becomes one busy time, and its title never leaves the file", (() => { const rows = busy(["DTSTART:20270302T170000Z", "DTEND:20270302T180000Z"]); return at(rows) === "03-02T17:00>03-02T18:00" && same(Object.keys(rows[0]), ["s", "e"]); })());
check("a time zone by name follows the clock change (March 14)", at(busy(["DTSTART;TZID=America/Los_Angeles:20270312T090000", "DTEND;TZID=America/Los_Angeles:20270312T100000"], ["DTSTART;TZID=America/Los_Angeles:20270315T090000", "DTEND;TZID=America/Los_Angeles:20270315T100000"])) === "03-12T17:00>03-12T18:00 03-15T16:00>03-15T17:00");
check("a weekly meeting repeats, keeps its clock time over the change, and skips the day that was taken out", at(busy(["DTSTART;TZID=America/Los_Angeles:20260105T090000", "DTEND;TZID=America/Los_Angeles:20260105T093000", "RRULE:FREQ=WEEKLY;BYDAY=MO", "EXDATE;TZID=America/Los_Angeles:20270308T090000"])) === "03-01T17:00>03-01T17:30 03-15T16:00>03-15T16:30 03-22T16:00>03-22T16:30 03-29T16:00>03-29T16:30");
check("one repeat that was moved, and one that was cancelled", (() => {
  const main = ["UID:w", "DTSTART;TZID=America/Los_Angeles:20270301T090000", "DTEND;TZID=America/Los_Angeles:20270301T100000", "RRULE:FREQ=WEEKLY;COUNT=3"];
  const moved = ["UID:w", "RECURRENCE-ID;TZID=America/Los_Angeles:20270308T090000", "DTSTART;TZID=America/Los_Angeles:20270309T130000", "DTEND;TZID=America/Los_Angeles:20270309T140000"];
  const cancelled = ["UID:w", "RECURRENCE-ID;TZID=America/Los_Angeles:20270315T090000", "STATUS:CANCELLED", "DTSTART;TZID=America/Los_Angeles:20270315T090000", "DTEND;TZID=America/Los_Angeles:20270315T100000"];
  return at(busy(main, moved, cancelled)) === "03-01T17:00>03-01T18:00 03-09T21:00>03-09T22:00";
})());
check("a day off counts from midnight to midnight where the business is", at(busy(["DTSTART;VALUE=DATE:20270310", "DTEND;VALUE=DATE:20270312"])) === "03-10T08:00>03-12T08:00");
check("things that do not block stay free: shown as available, cancelled, free in Outlook", same(busy(["TRANSP:TRANSPARENT", "DTSTART:20270302T170000Z", "DTEND:20270302T180000Z"], ["STATUS:CANCELLED", "DTSTART:20270302T170000Z", "DTEND:20270302T180000Z"], ["X-MICROSOFT-CDO-BUSYSTATUS:FREE", "DTSTART:20270302T170000Z", "DTEND:20270302T180000Z"]), []));
check("a length instead of an end, and a time with no zone at all", at(busy(["DTSTART:20270302T170000Z", "DURATION:PT90M"], ["DTSTART:20270303T090000", "DTEND:20270303T100000"])) === "03-02T17:00>03-02T18:30 03-03T17:00>03-03T18:00");
check("Outlook's own names for time zones use the rules written in the file", (() => {
  const zone = ["BEGIN:VTIMEZONE", "TZID:Pacific Standard Time", "BEGIN:STANDARD", "DTSTART:16010101T020000", "TZOFFSETFROM:-0700", "TZOFFSETTO:-0800", "RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=1SU;BYMONTH=11", "END:STANDARD", "BEGIN:DAYLIGHT", "DTSTART:16010101T020000", "TZOFFSETFROM:-0800", "TZOFFSETTO:-0700", "RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=2SU;BYMONTH=3", "END:DAYLIGHT", "END:VTIMEZONE"].join("\r\n");
  const text = file(["DTSTART;TZID=Pacific Standard Time:20270312T090000", "DTEND;TZID=Pacific Standard Time:20270312T100000"], ["DTSTART;TZID=Pacific Standard Time:20270315T090000", "DTEND;TZID=Pacific Standard Time:20270315T100000"]).replace("BEGIN:VEVENT", `${zone}\r\nBEGIN:VEVENT`).replace("X-WR-TIMEZONE:America/Los_Angeles\r\n", "");
  return at(busyFromFile(ICAL, text, range, "UTC")) === "03-12T17:00>03-12T18:00 03-15T16:00>03-15T17:00";
})());
check("a long event that has repeated for years still blocks the first days we look at", at(busy(["DTSTART:20200104T120000Z", "DTEND:20200107T120000Z", "RRULE:FREQ=WEEKLY"])).startsWith("03-01T00:00>03-02T12:00 03-06T12:00>03-09T12:00"));
check("overlapping times become one, and everything is cut to the days we look at", at(merge([{ from: range.from - 9e9, to: range.from + 3_600_000 }, { from: range.from + 1_800_000, to: range.from + 7_200_000 }, { from: range.to + 1, to: range.to + 2 }], range)) === "03-01T00:00>03-01T02:00");
const reasonOf = (work) => { try { work(); return "none"; } catch (error) { return error.reason ?? `other ${error.message}`; } };
check("a web page, junk or an empty file is not a calendar", ["<html>sign in</html>", "", "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nEND:VCALENDAR"].every((text) => reasonOf(() => busyFromFile(ICAL, text, range, "UTC")) === "not_a_calendar"));
check("one broken event does not hide the others", at(busy(["DTSTART:soon"], ["DTSTART:20270302T170000Z", "DTEND:20270302T180000Z"])) === "03-02T17:00>03-02T18:00");
check("a file made to keep a computer busy is stopped quickly", (() => { const before = process.cpuUsage(); const reason = reasonOf(() => busy(...Array.from({ length: 20 }, () => ["DTSTART:20000101T000000Z", "DTEND:20000101T000001Z", "RRULE:FREQ=SECONDLY"]))); const used = process.cpuUsage(before); return reason === "too_big" && used.user + used.system < 3_000_000; })()); // the time of this work alone, in millionths of a second: the clock on the wall also counts what else the computer does

// ======== the whole thing against a pretend Google and a pretend database ========
const settings = { clientId: "pretend-client", clientSecret: "pretend-secret", returnUrl: "https://portal.example.test/client/receptionist" };
const who = { clientId: "c1", userId: "u1" };
const NOW = Date.parse("2027-03-01T00:20:00Z");
function world(o = {}) {
  const w = { signins: new Map(), rows: new Map(), busy: new Map(), problems: [], sent: new Map(), asked: [], events: new Map(), out: o.out ?? [], calendars: 0, revoked: [], links: { [GOOGLE]: file(["DTSTART:20270302T170000Z", "DTEND:20270302T180000Z"]) }, googleBusy: [{ start: "2027-03-02T09:00:00-08:00", end: "2027-03-02T10:00:00-08:00" }], ...o };
  const key = (c, s) => `${c}/${s}`;
  const json = (status, body) => ({ status, body });
  w.deps = {
    signInStart: async (c, u, hash, agreed) => { w.signins.set(hash, { c, u, agreed }); },
    signInTake: async (c, u, hash) => { const row = w.signins.get(hash); if (!row || row.c !== c || row.u !== u) return null; w.signins.delete(hash); return row.agreed; },
    connect: async (c, u, source, kind, secret) => { w.rows.set(key(c, source), { client_id: c, source, kind, secret, own_calendar_id: null, time_zone: "America/Los_Angeles" }); },
    claim: async (limit, c, s) => [...w.rows.values()].filter((r) => (!c || r.client_id === c) && (!s || r.source === s)).slice(0, limit),
    storeBusy: async (c, s, rows) => { w.busy.set(key(c, s), rows); },
    noteProblem: async (c, s, problem) => { w.problems.push(`${s} ${problem}`); },
    secretOf: async (c, s) => w.rows.get(key(c, s)) ?? null,
    disconnect: async (c, s) => { w.rows.delete(key(c, s)); w.busy.delete(key(c, s)); },
    setOwn: async (c, id) => { w.rows.get(key(c, "google")).own_calendar_id = id; w.sent.clear(); },
    outgoing: async () => ({ write: w.out.filter((i) => w.sent.get(i.id) !== i.mark), remove: [...w.sent.keys()].filter((id) => !w.out.some((i) => i.id === id)) }),
    markSent: async (c, written, removed) => { written.forEach((i) => w.sent.set(i.id, i.mark)); removed.forEach((id) => w.sent.delete(id)); },
    openLink: async (source, url) => (w.linkDown ? { ok: false, reason: w.linkDown } : w.links[url] ? { ok: true, text: w.links[url] } : { ok: false, reason: "gone" }),
    send: async (request) => {
      w.asked.push(request); const url = new URL(request.url);
      if (w.googleDown) throw new Error("no network");
      if (url.pathname === "/token") { const form = new URLSearchParams(request.body); if (form.get("grant_type") === "refresh_token") return w.takenBack ? json(400, { error: "invalid_grant" }) : json(200, { access_token: "pretend-access" }); return json(200, { access_token: "pretend-access", refresh_token: "pretend-refresh", scope: w.scope ?? `${google.BUSY_SCOPE} ${google.OWN_SCOPE}` }); }
      if (url.pathname === "/revoke") { w.revoked.push(new URLSearchParams(request.body).get("token")); return json(200, {}); }
      if (request.headers.Authorization !== "Bearer pretend-access") return json(401, {});
      if (url.pathname === "/calendar/v3/freeBusy") return json(200, w.busyAnswer ?? { calendars: { primary: { busy: JSON.parse(request.body).timeMin.startsWith("2027-03-01") ? w.googleBusy : [] } } });
      if (url.pathname === "/calendar/v3/calendars") { w.calendars += 1; w.events.clear(); w.liveCalendar = `own${w.calendars}@group.calendar.google.com`; return json(200, { id: w.liveCalendar }); }
      const m = /^\/calendar\/v3\/calendars\/([^/]+)\/events(?:\/([^/]+))?$/.exec(url.pathname);
      if (!m || decodeURIComponent(m[1]) !== w.liveCalendar) return json(404, {});
      if (request.method === "POST") { const e = JSON.parse(request.body); if (w.events.has(e.id)) return json(409, {}); w.events.set(e.id, e); return json(200, e); }
      if (request.method === "PUT") { w.events.set(m[2], JSON.parse(request.body)); return json(200, {}); }
      const had = w.events.delete(m[2]); return json(had ? 204 : 410, null);
    },
    ical: ICAL, now: () => NOW, random: () => "ab".repeat(32),
  };
  w.do = (action, body = {}) => handle(who, { action, ...body }, w.deps, "settings" in o ? o.settings : settings);
  return w;
}
const agreed = AGREED_VERSION;

{ // by link
  const w = world();
  check("a link is only used after the person agreed", (await w.do("link", { link: GOOGLE })).reason === "agree_first" && w.rows.size === 0);
  const r = await w.do("link", { link: GOOGLE, agreed, time_zone: "America/Los_Angeles" });
  check("a good link is read once, saved, and its busy times are there at once", r.ok && r.source === "google" && r.busy === 1 && w.rows.get("c1/google").kind === "link" && at(w.busy.get("c1/google")) === "03-02T17:00>03-02T18:00");
  check("the answer to the page never holds the link", !JSON.stringify(r).includes("private-"));
  check("a link that does not open is not saved, and the reason is plain", await (async () => { const x = world(); const a = await x.do("link", { link: OUTLOOK, agreed }); x.links[readLink(APPLE).url] = "<html>"; const b = await x.do("link", { link: APPLE, agreed }); return a.reason === "link_gone" && b.reason === "link_not_a_calendar" && x.rows.size === 0; })());
  w.linkDown = "unreachable"; const before = w.busy.get("c1/google"); const look = await w.do("look");
  check("when the calendar does not answer, the busy times we know stay", look.ok && look.good === 0 && same(w.busy.get("c1/google"), before) && w.problems.join() === "google unreachable");
  check("links work without any Google key, and the sign-in says it is not ready", await (async () => { const x = world({ settings: null }); return (await x.do("link", { link: GOOGLE, agreed })).ok && (await x.do("google_start", { agreed })).reason === "google_not_ready"; })());
  await w.do("remove", { source: "google" });
  check("removing a link takes the times along and asks Google nothing", w.rows.size === 0 && w.busy.size === 0 && w.asked.length === 0);
}
{ // by signing in
  const items = [{ id: "11111111-2222-4333-8444-555555555555", title: "Shop visit", starts_at: "2027-03-03T18:00:00Z", ends_at: "2027-03-03T19:00:00Z", mark: "a".repeat(32) }];
  const w = world({ out: items });
  check("the sign-in needs a yes first", (await w.do("google_start", {})).reason === "agree_first");
  const start = await w.do("google_start", { agreed }); const url = new URL(start.url); const state = url.searchParams.get("state");
  check("it asks for the two smallest permissions only, and comes back to our own page", url.hostname === "accounts.google.com" && url.searchParams.get("scope") === `${google.BUSY_SCOPE} ${google.OWN_SCOPE}` && url.searchParams.get("redirect_uri") === settings.returnUrl && url.searchParams.get("code_challenge_method") === "S256" && !start.url.includes("pretend-secret"));
  check("the one-time code is kept as a fingerprint only", w.signins.has(await sha256(state)) && !w.signins.has(state));
  check("somebody else cannot finish my sign-in", (await handle({ clientId: "c2", userId: "u2" }, { action: "google_finish", state, code: "pretend-code-123" }, w.deps, settings)).reason === "sign_in_expired" && w.asked.length === 0);
  const done = await w.do("google_finish", { state, code: "pretend-code-123" });
  check("after the sign-in the busy times are in, and our times are in a calendar of their own", done.ok && at(w.busy.get("c1/google")) === "03-02T17:00>03-02T18:00" && w.calendars === 1 && w.events.size === 1 && [...w.events.keys()][0] === "t11111111222243338444555555555555" && /^[a-v0-9]+$/.test([...w.events.keys()][0]));
  check("the code works once", (await w.do("google_finish", { state, code: "pretend-code-123" })).reason === "sign_in_expired");
  check("Google is only told a service and a time", (() => { const e = [...w.events.values()][0]; return same(Object.keys(e).sort(), ["end", "id", "start", "status", "summary", "visibility"]) && e.summary === "Shop visit" && e.visibility === "private"; })());
  check("the person's own calendar is only ever asked WHEN they are busy", w.asked.filter((r) => r.url.includes("primary") || (r.body ?? "").includes("primary")).every((r) => r.url.endsWith("/freeBusy")));
  w.asked.length = 0; await lookAgain(w.deps, settings, 5);
  check("a second look with nothing new writes nothing at Google", !w.asked.some((r) => /\/events/.test(r.url)));
  items[0] = { ...items[0], starts_at: "2027-03-04T18:00:00Z", ends_at: "2027-03-04T19:00:00Z", mark: "b".repeat(32) }; await lookAgain(w.deps, settings, 5);
  check("a moved appointment moves there too, and is still one event", w.events.size === 1 && [...w.events.values()][0].start.dateTime === "2027-03-04T18:00:00.000Z");
  w.liveCalendar = "deleted"; items[0] = { ...items[0], mark: "c".repeat(32) }; await lookAgain(w.deps, settings, 5);
  check("when the person deletes the Terium calendar it is made again and filled", w.calendars === 2 && w.events.size === 1 && w.sent.size === 1);
  w.out.length = 0; await lookAgain(w.deps, settings, 5);
  check("a cancelled appointment is taken away", w.events.size === 0 && w.sent.size === 0);
  w.busyAnswer = { calendars: { primary: { errors: [{ reason: "notFound" }], busy: [] } } }; const known = w.busy.get("c1/google"); await lookAgain(w.deps, settings, 5);
  check("an answer with an error in it is never read as free all day", same(w.busy.get("c1/google"), known) && w.problems.at(-1) === "google unreachable");
  w.busyAnswer = null; w.takenBack = true; await lookAgain(w.deps, settings, 5);
  check("a permission that was taken back asks for a new sign-in", w.problems.at(-1) === "google sign_in_again");
  w.googleDown = true; await w.do("remove", { source: "google" });
  check("disconnecting works even when Google does not answer", w.rows.size === 0 && w.busy.size === 0);
}
check("disconnecting gives the permission back to Google", await (async () => { const w = world(); const { url } = await w.do("google_start", { agreed }); await w.do("google_finish", { state: new URL(url).searchParams.get("state"), code: "pretend-code-123" }); await w.do("remove", { source: "google" }); return w.revoked.join() === "pretend-refresh"; })());
check("a box left empty on Google's page keeps nothing and gives the half permission back", await (async () => { const w = world({ scope: google.BUSY_SCOPE }); const { url } = await w.do("google_start", { agreed }); const r = await w.do("google_finish", { state: new URL(url).searchParams.get("state"), code: "pretend-code-123" }); return r.reason === "permission_missing" && w.rows.size === 0 && w.revoked.length === 1; })());
check("cancelling at Google and junk are plain answers", await (async () => { const w = world(); const { url } = await w.do("google_start", { agreed }); const a = await w.do("google_finish", { state: new URL(url).searchParams.get("state") }); return a.reason === "sign_in_cancelled" && (await w.do("google_finish", { state: "x", code: "y" })).reason === "sign_in_expired" && (await w.do("remove", { source: "other" })).reason === "request_invalid" && (await w.do("hack")).reason === "request_invalid" && (await handle(who, null, w.deps, settings)).reason === "request_invalid"; })());
check("one calendar that fails never stops the others", await (async () => { const w = world(); await w.do("link", { link: GOOGLE, agreed }); w.rows.set("c0/apple", { client_id: "c0", source: "apple", kind: "link", secret: APPLE, own_calendar_id: null, time_zone: null }); const r = await lookAgain(w.deps, settings, 5); return r.looked === 2 && r.good === 1; })());

// ======== what must stay true in the code ========
const dir = "docs/drafts/functions/calendar-connect"; const read = (f) => fs.readFileSync(`${dir}/${f}`, "utf8");
check("the pure files never log, read settings or open the network", ["links.ts", "busy.ts", "google.ts", "core.ts"].every((f) => !/console\.|Deno\.|process\.env|\bfetch\(/.test(read(f))));
check("off by default, checked before anything else, and no detail is ever logged", (() => { const s = read("index.ts"); return s.indexOf("CALENDAR_CONNECT_ENABLED\").toLowerCase()") < s.indexOf("adminClient(); const deps") && (s.match(/console\./g) ?? []).length === 1 && !/console\.\w+\([^)]*error/.test(s); })());
check("redirects are never followed by themselves", (read("index.ts").match(/redirect: "(manual|error)"/g) ?? []).length === 2 && (read("index.ts").match(/\bfetch\(/g) ?? []).length === 2);
check("the assistant's code never reads a busy time from another calendar", ["core.ts", "setup.ts", "index.ts", "knowledge.ts", "telnyx.ts"].every((f) => !/client_calendar_events|calendar_claim|freeBusy|client_calendar_connections/.test(fs.readFileSync(`docs/drafts/functions/receptionist-call-webhook/${f}`, "utf8"))));
check("still a draft: not among the real functions, and the migration is not a real one", !fs.existsSync("supabase/functions/calendar-connect") && !fs.readdirSync("supabase/migrations").some((f) => /connected_calendars/.test(f)));

// ======== the pages: the setup steps and the owner's button ========
const page = await import("../src/lib/calendarConnections.ts"); const setup = await import("../src/lib/receptionistSetup.ts"); const phone = await import("../src/lib/receptionistPhoneSetup.ts");
check("the page and the server mean the same words when a client agrees", page.AGREED_VERSION === AGREED_VERSION);
const week = setup.daysOf(null); const tuesday = (change) => setup.hoursOf(week.map((day) => (day.d === 2 ? { ...day, ...change } : day)));
check("opening hours go out and come back the same, with a lunch break and midnight", (() => { const { hours, problem } = tuesday({ to: "12:00", from2: "13:00", to2: "23:59" }); return problem === "" && hours.filter((h) => h.d === 2).map((h) => `${h.from}-${h.to}`).join() === "09:00-12:00,13:00-24:00" && JSON.stringify(setup.hoursOf(setup.daysOf(setup.readOpenHours(hours))).hours) === JSON.stringify(hours); })());
check("impossible hours are named by their day", ["to", "from2"].every((key) => /Tuesday/.test(tuesday({ [key]: "08:00", to2: key === "from2" ? "18:00" : "" }).problem)));
check("forbidden subjects are counted once each and kept short", setup.readTopics(" Staff  names\nstaff names\n\nPrices").topics.join() === "staff names,Prices" && /10/.test(setup.readTopics(Array.from({ length: 11 }, (_, n) => `t${n}`).join("\n")).problem) && /80/.test(setup.readTopics("x".repeat(81)).problem));
check("the owner's phone setup button is off, and every answer of the server has plain words", phone.phoneSetupOn === false && phone.phoneSetupResult({ ok: true }).ok && ["owner_only", "phone_key_missing", "ai_key_missing", "phone_key", "ai_key", "no_claude", "company"].every((reason) => !phone.phoneSetupResult({ ok: false, reason }).ok && !/^That did not work/.test(phone.phoneSetupResult({ ok: false, reason }).text)) && /^That did not work/.test(phone.phoneSetupResult(null).text) && phone.phoneSetupDay({ preparedAt: "x" }) === "" && /2026/.test(phone.phoneSetupDay({ preparedAt: "2026-12-27T20:00:00Z" })));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll calendar connection checks passed (offline, made-up calendars, pretend Google).");
process.exit(failures ? 1 : 0);
