// Web Link's way to the database: the link_ functions of draft 92. Their refusals are written for people, so they are shown as they are.
import type { LinkDays, LinkEvent, LinkFixTalk, LinkJob, LinkJobRow, LinkKind, LinkMe, LinkWeek } from "./webLink.ts";
import type { LinkPlan, OwnerLinkView } from "./webLinkPlan.ts";

export type LinkAnswer<T> = { ok: true; value: T } | { ok: false; message: string; hint: string };
type Failure = { code?: string; message: string; hint?: string | null };
type Db = { rpc: (name: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: Failure | null }> };
const failed = "That did not work right now. Nothing was changed. Please try again.";
const notLoaded = "This could not be loaded right now. Check your connection and try again.";
const reads = new Set(["link_me", "link_jobs", "link_job", "link_history", "link_days", "link_weeks", "link_read_invite", "link_plan", "owner_link", "owner_link_waiting"]);

const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
/** null when the answer is not a job, so a broken answer never looks like an empty job. */
export function readJob(value: unknown): LinkJob | null {
  return isObject(value) && isObject(value.job) && isObject(value.seat) && ["companies", "materials", "work", "deadlines", "late", "asks", "fixes"].every((key) => Array.isArray(value[key])) ? value as unknown as LinkJob : null;
}
const list = <T>(value: unknown) => (Array.isArray(value) ? value as T[] : null);
const readMe = (value: unknown) => (isObject(value) && typeof value.on === "boolean" ? value as unknown as LinkMe : null);
const readPlan = (value: unknown) => (isObject(value) && typeof value.jobs_allowed === "number" && typeof value.reference === "string" ? value as unknown as LinkPlan : null);
const readOwner = (value: unknown) => (isObject(value) && typeof value.on === "boolean" && Array.isArray(value.waiting) && Array.isArray(value.companies) ? value as unknown as OwnerLinkView : null);
const readDays = (value: unknown) => (isObject(value) && Array.isArray(value.pages) && typeof value.older === "boolean" ? value as unknown as LinkDays : null);
const done = () => true as const;
const id = (value: unknown) => (typeof value === "string" ? value : null);
export type FreshInvite = { code: string; expires_at: string };
const invite = (value: unknown) => (isObject(value) && typeof value.code === "string" ? { code: value.code, expires_at: String(value.expires_at ?? "") } : null);
export type OpenInvite = { from: string; name: string; for: "person" | "company"; job: string | null; side: string | null; has_company: boolean };

export function createLinkApi(client: Db) {
  async function ask<T>(name: string, args: Record<string, unknown> | undefined, read: (data: unknown) => T | null): Promise<LinkAnswer<T>> {
    const failure = reads.has(name) ? notLoaded : failed;
    try {
      const { data, error } = await client.rpc(name, args);
      if (error) {
        const hint = error.hint ?? "";
        return { ok: false, hint, message: error.code === "P0001" || hint.startsWith("link_") ? error.message : failure };
      }
      const value = read(data);
      return value === null ? { ok: false, message: failure, hint: "" } : { ok: true, value };
    } catch { return { ok: false, message: failure, hint: "" }; }
  }
  return {
    me: () => ask("link_me", undefined, readMe),
    startCompany: (name: string, person: string, trade: string) => ask("link_start_company", { company_name: name, my_name: person, company_trade: trade || null }, readMe),
    saveCompany: (name: string, trade: string) => ask("link_save_company", { company_name: name, company_trade: trade || null }, readMe),
    invitePerson: (name: string, email: string, role: string) => ask("link_invite_person", { target_name: name, target_email: email, target_role: role }, invite),
    setRole: (person: string, role: string) => ask("link_set_role", { target_person: person, target_role: role }, done),
    removePerson: (person: string) => ask("link_remove_person", { target_person: person }, done),
    cancelInvite: (target: string) => ask("link_cancel_invite", { target_invite: target }, done),
    readInvite: (code: string) => ask("link_read_invite", { target_code: code }, (value) => (isObject(value) && typeof value.name === "string" ? value as unknown as OpenInvite : null)),
    accept: (code: string, person: string, company: string, trade: string) => ask("link_accept", { target_code: code, my_name: person || null, company_name: company || null, company_trade: trade || null }, (value) => (isObject(value) ? { job: id(value.job_id) } : null)),
    jobs: () => ask("link_jobs", undefined, list<LinkJobRow>),
    job: (target: string) => ask("link_job", { target_job: target }, readJob),
    saveJob: (target: string | null, details: Record<string, unknown>) => ask("link_save_job", { target_job: target, details }, id),
    inviteCompany: (job: string, name: string, email: string, side: string, does: string) => ask("link_invite_company", { target_job: job, target_name: name, target_email: email, target_side: side, target_does: does || null }, invite),
    newCode: (seat: string, email: string) => ask("link_new_code", { target_seat: seat, target_email: email }, invite),
    save: (kind: LinkKind, job: string, item: string | null, details: Record<string, unknown>) => ask("link_save", { kind, target_job: job, target_item: item, details }, id),
    remove: (kind: LinkKind, job: string, item: string) => ask("link_remove", { kind, target_job: job, target_item: item }, done),
    saveNote: (kind: LinkKind, job: string, item: string, note: string, cost: string) => ask("link_save_note", { kind, target_job: job, target_item: item, my_note: note || null, my_cost: cost === "" ? null : Number(cost) }, done),
    sayLate: (kind: LinkKind, job: string, item: string, details: Record<string, unknown>, why: string) => ask("link_say_late", { kind, target_job: job, target_item: item, details, why: why || null }, done),
    gotIt: (job: string, item: string, saidAt: string) => ask("link_got_it", { target_job: job, target_item: item, said_at: saidAt }, done),
    sign: (job: string, item: string, details: Record<string, unknown>) => ask("link_sign", { target_job: job, target_item: item, details }, id),
    unsign: (job: string, delivery: string) => ask("link_unsign", { target_job: job, target_delivery: delivery }, done),
    answerDelivery: (job: string, delivery: string, agrees: boolean, words: string) => ask("link_answer_delivery", { target_job: job, target_delivery: delivery, agrees, words: words || null }, done),
    settleDelivery: (job: string, delivery: string) => ask("link_settle_delivery", { target_job: job, target_delivery: delivery }, done),
    askCompany: (job: string, kind: "question" | "change", seat: string, details: Record<string, unknown>) => ask("link_ask", { target_job: job, kind, to_seat: seat, details }, id),
    answerAsk: (job: string, target: string, says: "answered" | "yes" | "no" | "back", words: string) => ask("link_answer", { target_job: job, target_ask: target, says, words: words || null }, done),
    fix: (job: string, seat: string, details: Record<string, unknown>) => ask("link_fix", { target_job: job, to_seat: seat, details }, id),
    fixSay: (job: string, target: string, seen: number, says: LinkFixTalk["says"], words: string, day: string | null = null) => ask("link_fix_say", { target_job: job, target_fix: target, seen, says, words: words || null, new_day: day }, done),
    days: (job: string, until: string | null) => ask("link_days", { target_job: job, until }, readDays),
    weeks: (job: string) => ask("link_weeks", { target_job: job }, list<LinkWeek>),
    saveDay: (job: string, day: string, details: Record<string, unknown>, handIn: boolean) => ask("link_save_day", { target_job: job, target_day: day, details, hand_in: handIn }, id),
    dayBack: (job: string, page: string) => ask("link_day_back", { target_job: job, target_page: page }, done),
    addToDay: (job: string, page: string, words: string) => ask("link_add_to_day", { target_job: job, target_page: page, words }, done),
    saveSeat: (job: string, seat: string, details: Record<string, unknown>) => ask("link_save_seat", { target_job: job, target_seat: seat, details }, done),
    leave: (job: string, seat: string | null) => ask("link_leave_job", { target_job: job, target_seat: seat }, done),
    history: (job: string, before: number | null) => ask("link_history", { target_job: job, before_id: before }, list<LinkEvent>),
    plan: () => ask("link_plan", undefined, readPlan),
    askPlan: (jobs: number, note: string) => ask("link_ask_plan", { jobs, note: note || null }, readPlan),
    takeBack: () => ask("link_take_back", undefined, readPlan),
    saidPaid: (offered: string) => ask("link_said_paid", { offered }, readPlan),
    stopPlan: (stop: boolean) => ask("link_stop_plan", { stop }, readPlan),
    // The owner's side: refused for everybody else by the database.
    owner: (find = "") => ask("owner_link", { find: find || null }, readOwner),
    ownerWaiting: () => ask("owner_link_waiting", undefined, (value) => (typeof value === "number" ? value : null)),
    ownerAnswer: (company: string, asked: string, jobs: number, words: string, url: string) => ask("owner_answer_link", { target_company: company, asked, target_jobs: jobs, words, pay_url: url || null }, readOwner),
    ownerSwitch: (on: boolean) => ask("owner_save_link", { turn_on: on }, readOwner),
    ownerJobs: (company: string, jobs: number, settled: string | null = null) => ask("owner_save_link", { target_company: company, target_jobs: jobs, settled }, readOwner),
  };
}
export type LinkApi = ReturnType<typeof createLinkApi>;

/** After a login that is neither the owner nor a client: does this person work with Web Link, or are they about to? */
export async function belongsToLink(client: Db): Promise<boolean> {
  if (keptLinkInvite()) return true;
  const found = await createLinkApi(client).me();
  return found.ok && Boolean(found.value.company);
}

// ---- An invitation somebody opened. Kept on this device until it is used, because a new login first has to confirm its email address. ----
const KEY = "nxq-link-invite";
const looksRight = (code: string) => /^[A-Za-z0-9]{20,100}$/.test(code);
export const linkInviteAddress = (origin: string, code: string) => `${origin}/link/join#invite=${code}`; // after the #, so the code never reaches a server log
export function keptLinkInvite(): string { try { const code = window.localStorage.getItem(KEY) ?? ""; return looksRight(code) ? code : ""; } catch { return ""; } }
export function takeLinkInvite(hash: string): string {
  const code = new URLSearchParams(hash.replace(/^#/, "")).get("invite") ?? "";
  if (!looksRight(code)) return keptLinkInvite();
  try { window.localStorage.setItem(KEY, code); } catch { /* works as long as this page stays open */ }
  return code;
}
export function dropLinkInvite() { try { window.localStorage.removeItem(KEY); } catch { /* nothing was kept */ } }
