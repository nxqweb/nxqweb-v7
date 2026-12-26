// The rules of a client's own Google Business Profile connection. No network and no environment here: index.ts passes in the real database, the real Google and the settings (tests pass pretend ones).
//
// What Google's rules ask for, and where it is kept (Business Profile API policies and third-party policy, checked 2026-12-22):
//  * The client signs in at Google themselves and agrees in writing first: `consent_version` must be the text the page showed (start), and again for autopilot.
//  * Nothing is changed that the client did not see: a send names each field with the fingerprint of both values shown (`marks`). If either side moved since, nothing is sent.
//  * Autopilot only replaces a value that is still exactly what we sent before. Anything else waits for the client. It never undoes a change Google or somebody else made.
//  * The client hears about every automatic change at once (the database writes the message), and can disconnect at any moment; that also gives the permission back to Google.
//  * No Google content is stored, only the location number and fingerprints. The name, address and category are never sent, because a wrong one can take a profile offline.
import * as google from "./google.ts";

export const CONSENT_VERSION = "google-connect-1";
export const AUTOPILOT_VERSION = "google-autopilot-1";
const UUIDISH = /^[0-9a-f-]{36}$/i;

type ProfileRow = { status: "connected" | "needs_reconnect"; location_id: string | null; autopilot: boolean; last_sent: Record<string, string>; connected_at: string; consent_at: string };
export type State = { profile: ProfileRow | null; log: unknown[] };
export type EventInput = { kind: string; fields?: google.Fields[]; by?: "client" | "autopilot"; marks?: Record<string, string>; consentVersion?: string };
export type Deps = {
  state: (clientId: string) => Promise<State>;
  facts: (clientId: string) => Promise<google.Facts | null>;
  signInStart: (clientId: string, userId: string, stateHash: string, version: string) => Promise<void>;
  signInTake: (clientId: string, userId: string, stateHash: string) => Promise<string | null>;
  connect: (clientId: string, userId: string, token: string, version: string) => Promise<void>;
  token: (clientId: string) => Promise<string | null>;
  choose: (clientId: string, locationId: string) => Promise<boolean>;
  event: (clientId: string, event: EventInput) => Promise<void>;
  send: (request: google.Request) => Promise<{ status: number; body: unknown }>;
  random: () => string; // 64 lowercase hex characters
};
export type Who = { clientId: string; userId: string };
type No = { ok: false; reason: string };
const no = (reason: string): No => ({ ok: false, reason });
class Stop extends Error { reason: string; constructor(reason: string) { super(reason); this.reason = reason; } }

const bytes = async (value: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
export const sha256 = async (value: string) => [...await bytes(value)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
const base64url = (value: Uint8Array) => btoa(String.fromCharCode(...value)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
// The second half of the sign-in proof (PKCE). It is worked out from the one-time code and our own secret, so it never has to be stored or sent to the browser.
const verifierFor = (state: string, settings: google.Settings) => sha256(`${state}|${settings.clientSecret}`);

async function ask(deps: Deps, request: google.Request): Promise<unknown> {
  let answer: { status: number; body: unknown };
  try { answer = await deps.send(request); } catch { throw new Stop("google_down"); }
  if (answer.status >= 200 && answer.status < 300) return answer.body;
  throw new Stop(google.problemOf(answer.status, answer.body));
}
// Runs one action; every expected problem becomes a plain reason. A sign-in Google no longer accepts is written down once and switches autopilot off.
async function run<T>(who: Who, deps: Deps, work: () => Promise<T | No>): Promise<T | No> {
  try { return await work(); } catch (error) {
    if (!(error instanceof Stop)) throw error;
    if (error.reason === "needs_reconnect") await deps.event(who.clientId, { kind: "needs_reconnect" });
    return no(error.reason);
  }
}
async function access(who: Who, deps: Deps, settings: google.Settings): Promise<{ access: string; profile: ProfileRow }> {
  const { profile } = await deps.state(who.clientId);
  if (!profile) throw new Stop("not_connected");
  if (profile.status !== "connected") throw new Stop("reconnect_first");
  const saved = await deps.token(who.clientId);
  if (!saved) throw new Stop("needs_reconnect");
  const tokens = google.readTokens(await ask(deps, google.refreshToken(settings, saved)));
  if (!tokens.access) throw new Stop("google_down");
  return { access: tokens.access, profile };
}

export async function status(who: Who, deps: Deps) {
  const { profile, log } = await deps.state(who.clientId);
  return { ok: true as const, connected: Boolean(profile), needs_reconnect: profile?.status === "needs_reconnect", location_chosen: Boolean(profile?.location_id), autopilot: profile?.autopilot === true, log };
}

export async function start(who: Who, consentVersion: unknown, deps: Deps, settings: google.Settings) {
  if (consentVersion !== CONSENT_VERSION) return no("consent_needed");
  const state = deps.random();
  await deps.signInStart(who.clientId, who.userId, await sha256(state), CONSENT_VERSION);
  return { ok: true as const, url: google.signInUrl(settings, state, base64url(await bytes(await verifierFor(state, settings)))) };
}

export async function finish(who: Who, code: unknown, state: unknown, deps: Deps, settings: google.Settings) {
  if (typeof state !== "string" || !/^[0-9a-f]{64}$/.test(state)) return no("sign_in_expired");
  // Used up first: a code that was started by somebody else, or used before, never reaches Google.
  const version = await deps.signInTake(who.clientId, who.userId, await sha256(state));
  if (!version) return no("sign_in_expired");
  if (typeof code !== "string" || code.length < 10 || code.length > 2048) return no("sign_in_cancelled");
  try {
    const tokens = google.readTokens(await ask(deps, google.exchangeCode(settings, code, await verifierFor(state, settings))));
    if (!tokens.allowed) return no("permission_missing"); // the person unticked the box on Google's page
    if (!tokens.refresh) return no("sign_in_cancelled");
    await deps.connect(who.clientId, who.userId, tokens.refresh, version);
    return { ok: true as const };
  } catch (error) {
    if (!(error instanceof Stop)) throw error;
    return no(error.reason === "needs_reconnect" || error.reason === "refused" ? "sign_in_expired" : error.reason);
  }
}

export const locations = (who: Who, deps: Deps, settings: google.Settings) => run(who, deps, async () => {
  const { access: key } = await access(who, deps, settings);
  const accounts = google.accountNames(await ask(deps, google.listAccounts(key))).slice(0, 5);
  const found: google.LocationChoice[] = [];
  for (const account of accounts) found.push(...google.locationChoices(await ask(deps, google.listLocations(key, account))));
  return { ok: true as const, locations: [...new Map(found.map((row) => [row.id, row])).values()].slice(0, 100) };
});

export const choose = (who: Who, locationId: unknown, deps: Deps, settings: google.Settings) => run(who, deps, async () => {
  if (typeof locationId !== "string" || !/^locations\/[0-9]{1,30}$/.test(locationId)) return no("request_invalid");
  const { access: key } = await access(who, deps, settings);
  await ask(deps, google.getLocation(key, locationId)); // proves this Google sign-in may open it
  return await deps.choose(who.clientId, locationId) ? { ok: true as const } : no("location_taken");
});

export type Row = { field: google.Fields; state: "same" | "different" | "nothing_to_send"; ours: google.Side["show"]; google: google.Side["show"]; mark: string };
type Look = { key: string; profile: ProfileRow; locationId: string; facts: google.Facts; seen: google.Seen; rows: Row[]; prints: Record<google.Fields, string> };
const printOf = (field: google.Fields, value: google.Side) => sha256(`${field}|${value.key}`);

async function look(who: Who, deps: Deps, settings: google.Settings): Promise<Look> {
  const { access: key, profile } = await access(who, deps, settings);
  if (!profile.location_id) throw new Stop("choose_location");
  const facts = await deps.facts(who.clientId);
  if (!facts) throw new Stop("details_missing");
  const seen = google.readLocation(await ask(deps, google.getLocation(key, profile.location_id)));
  const ours = google.ourValues(facts);
  const prints = {} as Record<google.Fields, string>;
  const rows: Row[] = [];
  for (const field of google.FIELDS) {
    prints[field] = await printOf(field, seen.values[field]);
    rows.push({ field, state: !ours[field].key ? "nothing_to_send" : ours[field].key === seen.values[field].key ? "same" : "different", ours: ours[field].show, google: seen.values[field].show, mark: await sha256(JSON.stringify([field, ours[field].show, seen.values[field].key])) });
  }
  return { key, profile, locationId: profile.location_id, facts, seen, rows, prints };
}

export const compare = (who: Who, deps: Deps, settings: google.Settings) => run(who, deps, async () => {
  const { seen, rows, facts } = await look(who, deps, settings);
  return { ok: true as const, title: seen.title, same_name: seen.title.toLowerCase() === facts.name.trim().toLowerCase(), maps_url: seen.mapsUrl, review_url: seen.reviewUrl, google_changed: seen.googleChanged, waiting: seen.waiting, rows };
});

// Google checks the change first without making it (validateOnly), then it is made. What Google shows afterwards is fingerprinted, so autopilot can recognize it later.
async function sendFields(who: Who, view: Look, fields: google.Fields[], by: "client" | "autopilot", deps: Deps) {
  await ask(deps, google.updateLocation(view.key, view.locationId, fields, view.facts, view.seen, true));
  try { await ask(deps, google.updateLocation(view.key, view.locationId, fields, view.facts, view.seen, false)); }
  catch (error) { throw error instanceof Stop && error.reason === "google_down" ? new Stop("unsure") : error; } // it may or may not have gone through: the page compares again
  const ours = google.ourValues(view.facts);
  const marks: Record<string, string> = {};
  for (const field of fields) marks[field] = await printOf(field, ours[field]);
  await deps.event(who.clientId, { kind: "sent", fields, by, marks });
  return { ok: true as const, sent: fields };
}

export const send = (who: Who, marks: unknown, deps: Deps, settings: google.Settings) => run(who, deps, async () => {
  const chosen = marks && typeof marks === "object" && !Array.isArray(marks) ? marks as Record<string, unknown> : {};
  const names = Object.keys(chosen);
  if (!names.length || names.some((name) => !google.FIELDS.includes(name as google.Fields))) return no("request_invalid");
  const view = await look(who, deps, settings);
  if (view.seen.googleChanged) return no("google_changed"); // Google suggests its own edit: the client answers that at Google first
  const rows = view.rows.filter((row) => names.includes(row.field));
  if (rows.some((row) => row.mark !== chosen[row.field] || row.state !== "different")) return no("changed_since");
  return sendFields(who, view, rows.map((row) => row.field), "client", deps);
});

export const autopilot = (who: Who, on: unknown, consentVersion: unknown, deps: Deps, settings: google.Settings) => run(who, deps, async () => {
  if (on === false) { await deps.event(who.clientId, { kind: "autopilot_off" }); return { ok: true as const, autopilot: false }; }
  if (on !== true) return no("request_invalid");
  if (consentVersion !== AUTOPILOT_VERSION) return no("consent_needed");
  const view = await look(who, deps, settings);
  // Fields that already match are safe to keep in step from now on. Fields that differ first need one send by the client.
  const marks: Record<string, string> = {};
  for (const row of view.rows) if (row.state === "same") marks[row.field] = view.prints[row.field];
  await deps.event(who.clientId, { kind: "autopilot_on", marks, consentVersion: AUTOPILOT_VERSION });
  return { ok: true as const, autopilot: true };
});

// Called right after the client saves their details (and later by a daily check, once one is approved). Does nothing unless autopilot is on.
export const keepInStep = (who: Who, deps: Deps, settings: google.Settings) => run(who, deps, async () => {
  const { profile } = await deps.state(who.clientId);
  if (!profile?.autopilot) return { ok: true as const, sent: [] as google.Fields[], needs_ok: [] as google.Fields[] };
  const view = await look(who, deps, settings);
  const different = view.rows.filter((row) => row.state === "different");
  const safe = view.seen.googleChanged || view.seen.waiting ? [] : different.filter((row) => view.profile.last_sent[row.field] === view.prints[row.field]);
  const waits = different.filter((row) => !safe.includes(row)).map((row) => row.field);
  if (waits.length && !view.seen.waiting) await deps.event(who.clientId, { kind: "needs_ok", fields: waits, by: "autopilot" });
  if (safe.length) await sendFields(who, view, safe.map((row) => row.field), "autopilot", deps);
  return { ok: true as const, sent: safe.map((row) => row.field), needs_ok: waits };
});

// Our copy of the sign-in is always deleted, even when Google cannot be reached; `at_google` says whether Google confirmed too.
export async function disconnect(who: Who, deps: Deps) {
  const saved = await deps.token(who.clientId);
  let atGoogle = false;
  if (saved) { try { const answer = await deps.send(google.revokeToken(saved)); atGoogle = answer.status === 200 || google.problemOf(answer.status, answer.body) === "needs_reconnect"; } catch { /* told to the client below */ } }
  await deps.event(who.clientId, { kind: "disconnected" });
  return { ok: true as const, at_google: atGoogle };
}

export async function handle(who: Who, body: Record<string, unknown> | null, deps: Deps, settings: google.Settings): Promise<unknown> {
  if (!UUIDISH.test(who.clientId) || !UUIDISH.test(who.userId)) return no("request_invalid");
  switch (body?.action) {
    case "status": return status(who, deps);
    case "start": return start(who, body.consent_version, deps, settings);
    case "finish": return finish(who, body.code, body.state, deps, settings);
    case "locations": return locations(who, deps, settings);
    case "choose": return choose(who, body.location_id, deps, settings);
    case "compare": return compare(who, deps, settings);
    case "send": return send(who, body.marks, deps, settings);
    case "autopilot": return autopilot(who, body.on, body.consent_version, deps, settings);
    case "keep_in_step": return keepInStep(who, deps, settings);
    case "disconnect": return disconnect(who, deps);
    default: return no("request_invalid");
  }
}
