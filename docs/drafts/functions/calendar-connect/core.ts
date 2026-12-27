// The rules for connecting a business's own calendar. No network and no environment: index.ts passes in the real database, the real internet and the settings; tests pass pretend ones.
//  * The person agrees first, in the words the page showed (AGREED_VERSION). New words need a new version here and on the page (src/lib/calendarConnections.ts).
//  * A link is opened once before it is saved, so "connected" always means "we read it".
//  * Only busy times are kept. Nothing about them is ever told to a caller or to the assistant.
//  * When a look fails, the busy times we know stay. A free hour shown by mistake is worse than a busy one.
import { busyFromFile, CalendarProblem, merge, zoneWorks, type Busy, type Range } from "./busy.ts";
import * as google from "./google.ts";
import { readLink, type Source } from "./links.ts";

export const AGREED_VERSION = "calendar-connect-1";
export const LOOK_AHEAD_DAYS = 180;
type Problem = "gone" | "unreachable" | "not_a_calendar" | "too_big" | "sign_in_again";
export type Claimed = { client_id: string; source: Source; kind: "link" | "account"; own_calendar_id: string | null; secret: string; time_zone: string | null };
export type Fetched = { ok: true; text: string } | { ok: false; reason: "gone" | "unreachable" | "too_big" };
export type Deps = {
  signInStart: (clientId: string, userId: string, stateHash: string, agreed: string) => Promise<void>;
  signInTake: (clientId: string, userId: string, stateHash: string) => Promise<string | null>;
  connect: (clientId: string, userId: string, source: Source, kind: "link" | "account", secret: string, agreed: string) => Promise<void>;
  claim: (limit: number, clientId: string | null, source: Source | null) => Promise<Claimed[]>;
  storeBusy: (clientId: string, source: Source, rows: Busy[]) => Promise<void>;
  noteProblem: (clientId: string, source: Source, problem: Problem) => Promise<void>;
  secretOf: (clientId: string, source: Source) => Promise<{ kind: string; secret: string } | null>;
  disconnect: (clientId: string, source: Source) => Promise<void>;
  setOwn: (clientId: string, calendarId: string) => Promise<void>;
  outgoing: (clientId: string) => Promise<{ write: google.Outgoing[]; remove: string[] }>;
  markSent: (clientId: string, written: { id: string; mark: string }[], removed: string[]) => Promise<void>;
  openLink: (source: Source, url: string) => Promise<Fetched>;
  send: (request: google.Request) => Promise<{ status: number; body: unknown }>;
  ical: Parameters<typeof busyFromFile>[0];
  random: () => string; // 64 lowercase hex characters
  now: () => number;
};
export type Who = { clientId: string; userId: string };
const no = (reason: string) => ({ ok: false as const, reason });
const SOURCES = ["google", "apple", "outlook"] as const;
const sourceOf = (value: unknown): Source | null => SOURCES.find((source) => source === value) ?? null;
class Stop extends Error { reason: string; constructor(reason: string) { super(reason); this.reason = reason; } }

const bytes = async (value: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
export const sha256 = async (value: string) => [...await bytes(value)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
const base64url = (value: Uint8Array) => btoa(String.fromCharCode(...value)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
// The second half of the sign-in proof (PKCE), worked out from the one-time code and our own secret, so it is never stored and never in the browser.
const verifierFor = (state: string, settings: google.Settings) => sha256(`${state}|${settings.clientSecret}`);
const rangeAt = (now: number): Range => { const from = Math.floor(now / 3_600_000) * 3_600_000; return { from, to: from + LOOK_AHEAD_DAYS * 86_400_000 }; };

async function ask(deps: Deps, request: google.Request, fine: number[] = []): Promise<{ status: number; body: unknown }> {
  let answer: { status: number; body: unknown };
  try { answer = await deps.send(request); } catch { throw new Stop("unreachable"); }
  if ((answer.status >= 200 && answer.status < 300) || fine.includes(answer.status)) return answer;
  throw new Stop(google.problemOf(answer.status, answer.body));
}

// ---------- what the page can ask for
export async function connectLink(who: Who, body: Record<string, unknown>, deps: Deps) {
  if (body.agreed !== AGREED_VERSION) return no("agree_first");
  const link = readLink(body.link);
  if (!link.ok) return no(link.reason);
  const file = await deps.openLink(link.source, link.url);
  if (!file.ok) return no(`link_${file.reason}`);
  let rows: Busy[];
  try { rows = busyFromFile(deps.ical, file.text, rangeAt(deps.now()), zoneWorks(body.time_zone) ? body.time_zone : "UTC"); }
  catch (error) { if (error instanceof CalendarProblem) return no(`link_${error.reason}`); throw error; }
  await deps.connect(who.clientId, who.userId, link.source, "link", link.url, AGREED_VERSION);
  await deps.storeBusy(who.clientId, link.source, rows);
  return { ok: true as const, source: link.source, busy: rows.length };
}

export async function googleStart(who: Who, body: Record<string, unknown>, deps: Deps, settings: google.Settings | null) {
  if (!settings) return no("google_not_ready");
  if (body.agreed !== AGREED_VERSION) return no("agree_first");
  const state = deps.random();
  await deps.signInStart(who.clientId, who.userId, await sha256(state), AGREED_VERSION);
  return { ok: true as const, url: google.signInUrl(settings, state, base64url(await bytes(await verifierFor(state, settings)))) };
}
export async function googleFinish(who: Who, body: Record<string, unknown>, deps: Deps, settings: google.Settings | null) {
  if (!settings) return no("google_not_ready");
  const { code, state } = body;
  if (typeof state !== "string" || !/^[0-9a-f]{64}$/.test(state)) return no("sign_in_expired");
  // Used up first: a code that was started by somebody else, or used before, never reaches Google.
  const agreed = await deps.signInTake(who.clientId, who.userId, await sha256(state));
  if (!agreed) return no("sign_in_expired");
  if (typeof code !== "string" || code.length < 10 || code.length > 2048) return no("sign_in_cancelled");
  let tokens: ReturnType<typeof google.readTokens>;
  try { tokens = google.readTokens((await ask(deps, google.exchangeCode(settings, code, await verifierFor(state, settings)))).body); }
  catch (error) { if (error instanceof Stop) return no(error.reason === "unreachable" ? "google_down" : "sign_in_expired"); throw error; }
  if (!tokens.refresh) return no("sign_in_cancelled");
  if (!tokens.busyAllowed || !tokens.ownAllowed) { // a box on Google's page was left empty: nothing is kept, and the half permission is given back
    try { await deps.send(google.revokeToken(tokens.refresh)); } catch { /* the person can also remove it in their Google account */ }
    return no("permission_missing");
  }
  await deps.connect(who.clientId, who.userId, "google", "account", tokens.refresh, agreed);
  await lookAgain(deps, settings, 1, who.clientId, "google");
  return { ok: true as const, source: "google" as const };
}
export async function remove(who: Who, body: Record<string, unknown>, deps: Deps) {
  const source = sourceOf(body.source);
  if (!source) return no("request_invalid");
  const saved = await deps.secretOf(who.clientId, source);
  // Giving the permission back is a courtesy to the person: when Google does not answer, everything on our side still goes.
  if (saved?.kind === "account") { try { await deps.send(google.revokeToken(saved.secret)); } catch { /* removed here anyway */ } }
  await deps.disconnect(who.clientId, source);
  return { ok: true as const };
}

// ---------- looking at connected calendars (the timer, and "Look again now")
async function lookAtLink(row: Claimed, deps: Deps) {
  const link = readLink(row.secret);
  if (!link.ok) throw new Stop("gone");
  const file = await deps.openLink(link.source, link.url);
  if (!file.ok) throw new Stop(file.reason);
  await deps.storeBusy(row.client_id, row.source, busyFromFile(deps.ical, file.text, rangeAt(deps.now()), row.time_zone ?? "UTC"));
}
async function lookAtGoogle(row: Claimed, deps: Deps, settings: google.Settings) {
  const access = google.readTokens((await ask(deps, google.refreshToken(settings, row.secret))).body).access;
  if (!access) throw new Stop("unreachable");
  const range = rangeAt(deps.now()); const times: { from: number; to: number }[] = [];
  for (const request of google.busyRequests(access, range)) {
    const piece = google.readBusy((await ask(deps, request)).body);
    if (!piece) throw new Stop("unreachable");
    times.push(...piece);
  }
  // Our times go out first, so a problem there is noted; what is busy is stored last and marks the look as good.
  await sendOurs(row, access, deps);
  await deps.storeBusy(row.client_id, "google", merge(times, range));
}
async function sendOurs(row: Claimed, access: string, deps: Deps) {
  let own = row.own_calendar_id;
  const makeOwn = async () => {
    const id = google.readOwnId((await ask(deps, google.createOwn(access, row.time_zone ?? "UTC"))).body);
    if (!id) throw new Stop("unreachable");
    await deps.setOwn(row.client_id, id);
    return id;
  };
  own ??= await makeOwn();
  for (let round = 0; round < 2; round += 1) {
    const { write, remove: gone } = await deps.outgoing(row.client_id);
    const written: { id: string; mark: string }[] = []; const removed: string[] = []; let missing = false;
    try {
      for (const item of write) {
        let answer = await ask(deps, google.insertEvent(access, own, item), [404, 409]);
        if (answer.status === 409) answer = await ask(deps, google.replaceEvent(access, own, item), [404]); // it is there already, or was deleted there: ours counts
        if (answer.status === 404) { missing = true; break; }
        written.push({ id: item.id, mark: item.mark });
      }
      if (!missing) for (const id of gone) { await ask(deps, google.removeEvent(access, own, id), [404, 410]); removed.push(id); }
    } finally { if (!missing && (written.length || removed.length)) await deps.markSent(row.client_id, written, removed); } // what went out counts, even when the rest failed
    if (!missing) return;
    own = await makeOwn(); // the person deleted "Terium bookings": make it again, once, and fill it from the start
  }
}

export async function lookAgain(deps: Deps, settings: google.Settings | null, limit: number, clientId: string | null = null, source: Source | null = null): Promise<{ looked: number; good: number }> {
  const rows = await deps.claim(limit, clientId, source);
  let good = 0;
  for (const row of rows) {
    try {
      if (row.kind === "link") await lookAtLink(row, deps);
      else if (settings) await lookAtGoogle(row, deps, settings);
      else throw new Stop("unreachable");
      good += 1;
    } catch (error) {
      const reason = error instanceof Stop || error instanceof CalendarProblem ? error.reason : "unreachable";
      const known = (["gone", "unreachable", "not_a_calendar", "too_big", "sign_in_again"] as const).find((item) => item === reason) ?? "unreachable";
      await deps.noteProblem(row.client_id, row.source, known);
    }
  }
  return { looked: rows.length, good };
}

export async function handle(who: Who, body: Record<string, unknown> | null, deps: Deps, settings: google.Settings | null): Promise<Record<string, unknown>> {
  switch (body?.action) {
    case "link": return await connectLink(who, body, deps);
    case "google_start": return await googleStart(who, body, deps, settings);
    case "google_finish": return await googleFinish(who, body, deps, settings);
    case "look": { const done = await lookAgain(deps, settings, 3, who.clientId); return done.looked === 0 ? no("just_looked") : { ok: true, ...done }; }
    case "remove": return await remove(who, body, deps);
    default: return no("request_invalid");
  }
}
