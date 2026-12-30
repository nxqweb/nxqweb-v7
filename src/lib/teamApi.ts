// The main account's side of staff logins: who is on the team, invitations, roles. The switch is in staffConfig.ts, the connection in teamConfig.ts.
import { staffRoles, type StaffRole } from "./staffAccess.ts";

export type TeamMember = { id: string; name: string; email: string; role: StaffRole; paused: boolean; since: string; twoStep: boolean; places: string[] };
export type TeamInvite = { id: string; name: string; email: string; role: StaffRole; expiresAt: string; places: string[] };
export type TeamActivity = { id: string; who: string; what: string; about: string; at: string };
export type Team = { seats: number; requireTwoStep: boolean; members: TeamMember[]; invites: TeamInvite[]; activity: TeamActivity[] };
export type TeamAnswer<T> = { ok: true; value: T } | { ok: false; message: string };
export type TeamApi = {
  load(): Promise<TeamAnswer<Team>>;
  invite(email: string, name: string, role: StaffRole, places?: string[]): Promise<TeamAnswer<{ code: string }>>;
  cancelInvite(id: string): Promise<TeamAnswer<true>>;
  change(id: string, change: { role?: StaffRole; paused?: boolean; places?: string[] }): Promise<TeamAnswer<true>>;
  remove(id: string): Promise<TeamAnswer<true>>;
  requireTwoStep(on: boolean): Promise<TeamAnswer<true>>;
};

const rows = (value: unknown) => (Array.isArray(value) ? value : []).filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object");
const text = (value: unknown) => (typeof value === "string" ? value : "");
const ids = (value: unknown) => (Array.isArray(value) ? value : []).filter((id): id is string => typeof id === "string");
const role = (value: unknown): StaffRole => staffRoles.find((item) => item.key === value)?.key ?? "viewer";

/** null when the answer is not a team, so a broken answer never looks like an empty team. */
export function readTeam(value: unknown): Team | null {
  const team = value && typeof value === "object" ? value as Record<string, unknown> : {};
  if (typeof team.seats !== "number") return null;
  return {
    seats: team.seats, requireTwoStep: team.require_two_step === true,
    members: rows(team.members).map((m) => ({ id: text(m.id), name: text(m.name), email: text(m.email), role: role(m.role), paused: m.status === "suspended", since: text(m.since), twoStep: m.two_step === true, places: ids(m.places) })),
    invites: rows(team.invites).map((i) => ({ id: text(i.id), name: text(i.name), email: text(i.email), role: role(i.role), expiresAt: text(i.expires_at), places: ids(i.places) })),
    activity: rows(team.activity).map((a) => ({ id: String(a.id ?? ""), who: text(a.who), what: text(a.what), about: text(a.about), at: text(a.at) })),
  };
}

export const inviteLink = (origin: string, code: string) => `${origin}/portal/join#invite=${code}`; // after the #, so the code never reaches a server log

type Answer = PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>;
type Db = { rpc: (name: string, args?: Record<string, unknown>) => Answer };
const failed = "That did not work right now. Nothing was changed. Please try again.";

async function settle<T>(asked: Answer, read: (data: unknown) => T | null): Promise<TeamAnswer<T>> {
  try {
    const result = await asked;
    if (result.error) return { ok: false, message: result.error.code === "P0001" ? result.error.message : failed }; // P0001: a sentence draft 76 wrote for people
    const value = read(result.data);
    return value === null ? { ok: false, message: failed } : { ok: true, value };
  } catch { return { ok: false, message: failed }; }
}
const done = () => true as const;
const readCode = (data: unknown) => { const code = text((data as { code?: unknown } | null)?.code); return code ? { code } : null; };

export function createTeamApi(client: Db): TeamApi {
  return {
    load: () => settle(client.rpc("client_team"), readTeam),
    // The locations are only sent when there are any to choose from, so this also works before draft 90 is applied.
    invite: (email, name, wanted, places) => settle(client.rpc("client_invite_staff", { target_email: email, target_name: name, target_role: wanted, ...(places ? { target_places: places } : {}) }), readCode),
    cancelInvite: (id) => settle(client.rpc("client_cancel_staff_invite", { target_invite_id: id }), done),
    change: (id, change) => settle(client.rpc("client_change_staff", { target_member_id: id, target_role: change.role ?? null, target_paused: change.paused ?? null, ...(change.places ? { target_places: change.places } : {}) }), done),
    remove: (id) => settle(client.rpc("client_remove_staff", { target_member_id: id }), done),
    requireTwoStep: (on) => settle(client.rpc("client_set_staff_two_step", { target_on: on }), done),
  };
}
