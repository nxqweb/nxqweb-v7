// Offline test: a client's own Google Business Profile connection (draft function docs/drafts/functions/google-business, database draft 45).
// Everything runs against a PRETEND Google and a PRETEND database: no network, no real account, no key. This is not proof against the real Google.
import fs from "node:fs";
import * as core from "../docs/drafts/functions/google-business/core.ts";
import * as google from "../docs/drafts/functions/google-business/google.ts";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const read = (p) => fs.readFileSync(p, "utf8");

const settings = { clientId: "pretend-id.apps.googleusercontent.com", clientSecret: "pretend-app-value", returnUrl: "https://portal.example.test/client/google" };
const who = { clientId: "11111111-1111-4111-8111-111111111111", userId: "22222222-2222-4222-8222-222222222222" };
const other = { clientId: who.clientId, userId: "33333333-3333-4333-8333-333333333333" };
const HOURS = [{ weekday: 1, start: "09:00", end: "17:00" }, { weekday: 5, start: "18:00", end: "24:00" }, { weekday: 6, start: "00:00", end: "02:00" }];
const FACTS = { name: "Maple Bikes", phone: "(512) 555-0100", website: "https://maplebikes.example/", description: "We fix bikes.", byAppointment: false, hours: HOURS };
const REFRESH = "pretend-refresh-value"; const ACCESS = "pretend-access-value";
const LOC = "locations/123";

function world(opts = {}) {
  const place = { name: LOC, title: "Maple Bikes", phoneNumbers: { primaryPhone: "+1 512-555-0100", additionalPhones: ["+1 512-555-0199"] }, websiteUri: "https://MapleBikes.example?utm_source=gbp", profile: { description: "Old words." }, regularHours: { periods: [] }, metadata: { mapsUri: "https://maps.google.com/maps?cid=1", newReviewUri: "https://search.google.com/local/writereview?placeid=x" }, ...opts.place };
  const db = { profile: opts.profile ?? null, log: [], token: opts.profile ? REFRESH : null, signin: null, events: [] };
  const requests = [];
  let challenge = "";
  const fail = (status, error) => ({ status, body: { error: { code: status, message: `secret-looking ${REFRESH}`, ...error } } });
  async function send(request) {
    requests.push(request);
    const forced = opts.on?.(request, requests.length);
    if (forced === "down") throw new Error(`socket hang up ${REFRESH}`);
    if (forced) return forced;
    const url = new URL(request.url);
    if (url.hostname === "oauth2.googleapis.com") {
      const form = new URLSearchParams(request.body);
      if (url.pathname === "/revoke") return form.get("token") === REFRESH ? { status: 200, body: {} } : { status: 400, body: { error: "invalid_token" } };
      if (form.get("client_secret") !== settings.clientSecret) return { status: 401, body: { error: "invalid_client" } };
      if (form.get("grant_type") === "authorization_code") {
        const hash = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(form.get("code_verifier")))).toString("base64url");
        if (hash !== challenge || form.get("code") !== "pretend-code-1" || form.get("redirect_uri") !== settings.returnUrl) return { status: 400, body: { error: "invalid_grant" } };
        return { status: 200, body: { access_token: ACCESS, refresh_token: opts.noRefresh ? undefined : REFRESH, scope: opts.scope ?? google.SCOPE } };
      }
      return form.get("refresh_token") === REFRESH ? { status: 200, body: { access_token: ACCESS } } : { status: 400, body: { error: "invalid_grant" } };
    }
    if (request.headers.Authorization !== `Bearer ${ACCESS}`) return fail(401);
    if (url.pathname === "/v1/accounts") return { status: 200, body: { accounts: [{ name: "accounts/1" }, { name: "accounts/2" }, { name: "../evil" }] } };
    if (url.pathname.endsWith("/locations")) return { status: 200, body: { locations: [{ name: LOC, title: "Maple Bikes", storefrontAddress: { locality: "Austin", administrativeArea: "TX" } }, { name: "locations/x y", title: "bad" }] } };
    if (url.pathname !== `/v1/${LOC}`) return fail(404);
    if (request.method === "GET") return { status: 200, body: structuredClone(place) };
    const body = JSON.parse(request.body); const mask = url.searchParams.get("updateMask").split(",");
    if (JSON.stringify(Object.keys(body).sort()) !== JSON.stringify([...mask].sort())) return fail(400);
    if (url.searchParams.get("validateOnly") !== "true") Object.assign(place, body);
    return { status: 200, body: structuredClone(place) };
  }
  const deps = {
    state: async () => ({ profile: db.profile ? structuredClone(db.profile) : null, log: db.log }), facts: async () => (opts.facts === undefined ? FACTS : opts.facts),
    signInStart: async (clientId, userId, hash, version) => { db.signin = { clientId, userId, hash, version }; },
    signInTake: async (clientId, userId, hash) => { const s = db.signin; if (!s || s.clientId !== clientId || s.userId !== userId || s.hash !== hash) return null; db.signin = null; return s.version; },
    connect: async (_c, _u, token) => { db.token = token; db.profile = { status: "connected", location_id: null, autopilot: false, last_sent: {} }; },
    token: async () => db.token, choose: async (_c, id) => { if (opts.taken) return false; db.profile.location_id = id; db.profile.last_sent = {}; return true; },
    event: async (_c, event) => { db.events.push(event); if (event.kind === "disconnected") { db.profile = null; db.token = null; } if (event.kind === "sent" || event.kind === "autopilot_on") Object.assign(db.profile.last_sent, event.marks); if (event.kind === "autopilot_on") db.profile.autopilot = true; if (event.kind === "autopilot_off") db.profile.autopilot = false; if (event.kind === "needs_reconnect") { db.profile.status = "needs_reconnect"; db.profile.autopilot = false; } },
    send, random: () => "ab".repeat(32),
  };
  return { db, deps, requests, place, setChallenge: (value) => { challenge = value; }, act: (body, person = who) => core.handle(person, body, deps, settings) };
}
const connected = (extra = {}) => ({ status: "connected", location_id: LOC, autopilot: false, last_sent: {}, ...extra });
const patches = (w) => w.requests.filter((r) => r.method === "PATCH");
const real = (w) => patches(w).filter((r) => r.url.endsWith("validateOnly=false"));
const everything = [];
const remember = (value) => { everything.push(JSON.stringify(value)); return value; };

// ---- sign-in
{
  const w = world();
  check("signing in needs the written agreement first", (await w.act({ action: "start" })).reason === "consent_needed" && (await w.act({ action: "start", consent_version: "old" })).reason === "consent_needed" && w.db.signin === null);
  const started = await w.act({ action: "start", consent_version: core.CONSENT_VERSION });
  const url = new URL(started.url); const state = url.searchParams.get("state"); w.setChallenge(url.searchParams.get("code_challenge"));
  check("the client goes to Google's own page, asked for one permission only, with a lasting sign-in", url.origin === "https://accounts.google.com" && url.searchParams.get("scope") === google.SCOPE && url.searchParams.get("access_type") === "offline" && url.searchParams.get("prompt") === "consent" && url.searchParams.get("redirect_uri") === settings.returnUrl && url.searchParams.get("code_challenge_method") === "S256" && !started.url.includes(settings.clientSecret));
  check("only a fingerprint of the one-time code is stored", w.db.signin.hash === await core.sha256(state) && w.db.signin.hash !== state);
  check("somebody else cannot finish the sign-in, and Google is not asked", (await w.act({ action: "finish", code: "pretend-code-1", state }, other)).reason === "sign_in_expired" && w.requests.length === 0);
  check("the right person can, once", (await w.act({ action: "finish", code: "pretend-code-1", state })).ok === true && w.db.token === REFRESH && (await w.act({ action: "finish", code: "pretend-code-1", state })).reason === "sign_in_expired");
}
for (const [name, opts, code, reason] of [["the permission box was left unticked", { scope: "openid" }, "pretend-code-1", "permission_missing"], ["no lasting sign-in came back", { noRefresh: true }, "pretend-code-1", "sign_in_cancelled"], ["the code is wrong", {}, "pretend-code-2", "sign_in_expired"], ["the client pressed Cancel at Google", {}, undefined, "sign_in_cancelled"]]) {
  const w = world(opts); const url = new URL((await w.act({ action: "start", consent_version: core.CONSENT_VERSION })).url); w.setChallenge(url.searchParams.get("code_challenge"));
  const result = remember(await w.act({ action: "finish", code, state: url.searchParams.get("state") }));
  check(`nothing is connected when ${name}`, result.reason === reason && w.db.token === null, result.reason);
}

// ---- choosing a location
{
  const w = world({ profile: connected({ location_id: null }) });
  const found = await w.act({ action: "locations" });
  check("locations are listed once each, bad rows dropped", found.locations.length === 1 && found.locations[0].id === LOC && found.locations[0].place === "Austin, TX");
  check("comparing before choosing says so", (await w.act({ action: "compare" })).reason === "choose_location");
  check("a made-up or somebody else's location is refused", (await w.act({ action: "choose", location_id: "locations/../accounts" })).reason === "request_invalid" && (await w.act({ action: "choose", location_id: "locations/999" })).reason === "gone" && w.db.profile.location_id === null);
  check("a good one is saved", (await w.act({ action: "choose", location_id: LOC })).ok === true && w.db.profile.location_id === LOC);
  check("a location another client already has is refused", (await world({ profile: connected({ location_id: null }), taken: true }).act({ action: "choose", location_id: LOC })).reason === "location_taken");
}

// ---- hours: Google's shape and ours are the same week
const night = google.hoursForGoogle(HOURS);
check("a Friday that ends at 2 AM is one period for Google", night.periods.length === 2 && night.periods[1].openDay === "FRIDAY" && night.periods[1].closeDay === "SATURDAY" && night.periods[1].closeTime.hours === 2);
const weeks = [HOURS, [], Array.from({ length: 7 }, (_, weekday) => ({ weekday, start: "00:00", end: "24:00" })), [{ weekday: 6, start: "20:00", end: "24:00" }, { weekday: 0, start: "00:00", end: "03:30" }], [{ weekday: 2, start: "09:00", end: "12:00" }, { weekday: 2, start: "13:05", end: "24:00" }]];
const same = (a, b) => JSON.stringify([...a].sort((x, y) => x.weekday - y.weekday || x.start.localeCompare(y.start))) === JSON.stringify(b);
check("every kind of week survives the trip to Google and back (late nights, open all day, lunch break, week end)", weeks.every((week) => same(week, google.hoursFromGoogle(google.hoursForGoogle(week)))));
check("Google's own ways of writing it are read right (zeros left out, one long period for open 24/7)", same(weeks[2], google.hoursFromGoogle({ periods: [{ openDay: "SUNDAY", openTime: {}, closeDay: "SATURDAY", closeTime: { hours: 24 } }] })) && google.hoursFromGoogle({ periods: [{ openDay: "MONDAY", openTime: { hours: 9 }, closeDay: "MONDAY", closeTime: { hours: 17, minutes: 30 } }, { openDay: "x" }, null] })[0].end === "17:30" && google.hoursFromGoogle(null).length === 0);

// ---- comparing and sending
{
  const w = world({ profile: connected() });
  const seen = remember(await w.act({ action: "compare" }));
  const row = (field) => seen.rows.find((r) => r.field === field);
  check("harmless differences (phone punctuation, tracking tag, capital letters) count as the same", row("phone").state === "same" && row("website").state === "same" && seen.same_name === true);
  check("real differences are shown with both sides", row("description").state === "different" && row("description").google === "Old words." && row("hours").state === "different" && seen.review_url.startsWith("https://search.google.com/"));
  check("looking changes nothing at Google", patches(w).length === 0);
  check("a send needs the exact fingerprint of what was shown", (await w.act({ action: "send", marks: { description: "x" } })).reason === "changed_since" && (await w.act({ action: "send", marks: {} })).reason === "request_invalid" && (await w.act({ action: "send", marks: { title: "x" } })).reason === "request_invalid" && patches(w).length === 0);
  const sent = await w.act({ action: "send", marks: { description: row("description").mark } });
  check("only the approved field is sent, checked first without changing anything", sent.ok && patches(w).length === 2 && patches(w)[0].url.endsWith("validateOnly=true") && real(w).length === 1 && JSON.stringify(Object.keys(JSON.parse(real(w)[0].body))) === '["profile"]' && w.place.profile.description === "We fix bikes.");
  check("it is written down as the client's own change", w.db.events.at(-1).kind === "sent" && w.db.events.at(-1).by === "client");
  check("sending the same thing twice is refused, not repeated", (await w.act({ action: "send", marks: { description: row("description").mark } })).reason === "changed_since" && real(w).length === 1);
}
{
  const w = world({ profile: connected(), place: { phoneNumbers: { primaryPhone: "512-555-7777", additionalPhones: ["+1 512-555-0199"] } } });
  const mark = (await w.act({ action: "compare" })).rows.find((r) => r.field === "phone").mark;
  await w.act({ action: "send", marks: { phone: mark } });
  check("extra phone numbers on Google are kept when the main one changes", JSON.stringify(w.place.phoneNumbers.additionalPhones) === '["+1 512-555-0199"]' && w.place.phoneNumbers.primaryPhone === FACTS.phone);
}
{
  const w = world({ profile: connected(), facts: { ...FACTS, phone: "", website: "", description: "", byAppointment: true } });
  const seen = await w.act({ action: "compare" });
  check("an empty value of ours can never blank something on Google, and by-appointment hours are not sent", seen.rows.every((r) => r.state === "nothing_to_send") && (await w.act({ action: "send", marks: Object.fromEntries(seen.rows.map((r) => [r.field, r.mark])) })).reason === "changed_since" && patches(w).length === 0);
  check("no confirmed details yet: says so", (await world({ profile: connected(), facts: null }).act({ action: "compare" })).reason === "details_missing");
}
{
  const w = world({ profile: connected(), place: { metadata: { hasGoogleUpdated: true } } });
  const seen = await w.act({ action: "compare" });
  check("when Google suggests its own edit, nothing is sent over it", seen.google_changed === true && (await w.act({ action: "send", marks: { hours: seen.rows.find((r) => r.field === "hours").mark } })).reason === "google_changed" && patches(w).length === 0);
}

// ---- autopilot
{
  let facts = { ...FACTS };
  const w = world({ profile: connected() }); w.deps.facts = async () => facts;
  check("autopilot is off until the client agrees to its own text", (await w.act({ action: "autopilot", on: true, consent_version: core.CONSENT_VERSION })).reason === "consent_needed" && (await w.act({ action: "keep_in_step" })).sent.length === 0 && patches(w).length === 0);
  await w.act({ action: "autopilot", on: true, consent_version: core.AUTOPILOT_VERSION });
  let step = await w.act({ action: "keep_in_step" });
  check("a field that never matched waits for the client", step.sent.length === 0 && step.needs_ok.join() === "hours,description" && patches(w).length === 0 && w.db.events.at(-1).kind === "needs_ok");
  facts = { ...facts, phone: "(512) 555-0111" };
  step = await w.act({ action: "keep_in_step" });
  check("a field that was in step follows the client's new details by itself", step.sent.join() === "phone" && w.place.phoneNumbers.primaryPhone === "(512) 555-0111" && w.db.events.at(-1).by === "autopilot" && real(w).length === 1);
  w.place.phoneNumbers.primaryPhone = "512-555-9999"; // somebody changed it at Google
  step = await w.act({ action: "keep_in_step" });
  check("a change made at Google is never undone by autopilot", step.sent.length === 0 && step.needs_ok.includes("phone") && w.place.phoneNumbers.primaryPhone === "512-555-9999");
  facts = { ...facts, website: "https://new.example/" }; w.place.metadata.hasPendingEdits = true;
  check("while Google is still checking an earlier edit, autopilot waits", (await w.act({ action: "keep_in_step" })).sent.length === 0);
  await w.act({ action: "autopilot", on: false }); w.place.metadata.hasPendingEdits = false; const before = w.requests.length;
  check("switched off means off (Google is not even asked)", (await w.act({ action: "keep_in_step" })).sent.length === 0 && w.requests.length === before);
}

// ---- when things go wrong
const zero = { details: [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "RATE_LIMIT_EXCEEDED", metadata: { quota_limit_value: "0" } }] };
for (const [name, answer, reason] of [
  ["our project has no approval yet (limit of zero)", { status: 429, body: { error: { code: 429, ...zero } } }, "not_ready"], ["the API is not switched on", { status: 403, body: { error: { code: 403, details: [{ reason: "SERVICE_DISABLED" }] } } }, "not_ready"],
  ["too many requests", { status: 429, body: { error: {} } }, "busy"], ["this Google account lost access", { status: 403, body: { error: {} } }, "no_access"], ["Google is down", "down", "google_down"], ["Google answers with an error page", { status: 502, body: null }, "google_down"],
]) {
  const w = world({ profile: connected(), on: (r) => (r.url.includes("businessinformation") ? answer : null) });
  const result = remember(await w.act({ action: "compare" }));
  check(`plain reason when ${name}`, result.ok === false && result.reason === reason, result.reason);
}
{
  const w = world({ profile: connected({ autopilot: true }), on: (r) => (r.body?.includes("grant_type=refresh_token") ? { status: 400, body: { error: "invalid_grant" } } : null) });
  check("a sign-in Google no longer accepts: written down, autopilot off, then no more tries", (await w.act({ action: "compare" })).reason === "needs_reconnect" && w.db.profile.status === "needs_reconnect" && w.db.profile.autopilot === false && (await w.act({ action: "compare" })).reason === "reconnect_first" && w.requests.length === 1);
}
{
  const w = world({ profile: connected({ autopilot: true }), on: (r) => (r.url.endsWith("/token") ? { status: 401, body: { error: "invalid_client" } } : null) });
  check("a mistake in our own setup never throws a client's sign-in away", (await w.act({ action: "compare" })).reason === "not_ready" && w.db.profile.status === "connected" && w.db.profile.autopilot === true);
}
{
  const w = world({ profile: connected(), on: (r) => (r.method === "PATCH" && r.url.endsWith("validateOnly=false") ? "down" : null) });
  const mark = (await w.act({ action: "compare" })).rows.find((r) => r.field === "hours").mark;
  check("a send that got no answer is reported as unsure, never as done", (await w.act({ action: "send", marks: { hours: mark } })).reason === "unsure" && !w.db.events.some((e) => e.kind === "sent"));
  const x = world({ profile: connected(), on: (r) => (r.method === "PATCH" ? { status: 400, body: { error: {} } } : null) });
  const hours = (await x.act({ action: "compare" })).rows.find((r) => r.field === "hours").mark;
  check("a change Google refuses in the trial run is never made", (await x.act({ action: "send", marks: { hours } })).reason === "refused" && patches(x).length === 1);
}
for (const [name, on, atGoogle] of [["Google confirms", undefined, true], ["the client already removed it at Google", (r) => (r.url.endsWith("/revoke") ? { status: 400, body: { error: "invalid_token" } } : null), true], ["Google cannot be reached", () => "down", false]]) {
  const w = world({ profile: connected(), on });
  const result = await w.act({ action: "disconnect" });
  check(`disconnecting always deletes our copy (${name})`, result.ok && result.at_google === atGoogle && w.db.token === null && w.db.profile === null);
}
check("no answer ever carries a token, the app value or Google's own message", everything.length > 8 && !everything.some((value) => value.includes(REFRESH) || value.includes(ACCESS) || value.includes(settings.clientSecret) || value.includes("secret-looking")));
check("an unknown action or a missing client does nothing", (await world().act({ action: "constructor" })).reason === "request_invalid" && (await world().act(null)).reason === "request_invalid" && (await core.handle({ clientId: "", userId: "" }, { action: "status" }, world().deps, settings)).reason === "request_invalid");

// ---- the outside layer and the draft state
const index = read("docs/drafts/functions/google-business/index.ts"); const sql = read("docs/drafts/migrations/45_google_business_connection.sql");
check("off unless its switch is on, and that is checked before anything else is read", index.indexOf("if (!switchedOn())") > 0 && index.indexOf("if (!switchedOn())") < index.indexOf("adminClient();\n    const token"));
check("the client comes from the sign-in, never from the request", /eq\("auth_user_id", user\.id\)/.test(index) && !/body\.client/.test(index + read("docs/drafts/functions/google-business/core.ts")));
check("only Google's three addresses can be called, redirects are refused, and nothing private is logged", /HOSTS\.has/.test(index) && /redirect: "error"/.test(index) && (index.match(/console\./g) || []).length === 1);
const calls = [...index.matchAll(/call\("(\w+)", \{(.*?)\}\)/g)];
check("every database call and argument name exists in draft 45", calls.length === 7 && calls.every(([, name, args]) => { const signature = sql.match(new RegExp(`function public\\.${name}\\(([^)]*)\\)`))?.[1]; return signature && [...args.matchAll(/(\w+_(?:uuid|value)):/g)].every((m) => signature.includes(m[1])); }), calls.map((c) => c[1]).join());
check("it is still only a draft (not in the functions folder, not in the manifest)", !fs.existsSync("supabase/functions/google-business") && !read("scripts/edge-function-manifest.mjs").includes("google-business") && !read("supabase/config.toml").includes("google-business"));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll Google Business checks passed (offline, pretend Google).");
process.exit(failures ? 1 : 0);
