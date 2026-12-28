// The staff side's way to the database. A staff login is not the client, so the normal functions refuse it. Every call goes through staff_do() of draft 76 instead, which checks the person, the role and the action
// before it runs exactly that one function for the business. The pages themselves do not have to know: they call supabase.rpc() as always.
import type { SupabaseClient } from "@supabase/supabase-js";
import { markStaff } from "./staffConfig.ts";
import { readStaffAccess, type StaffAccess } from "./staffAccess.ts";

type Rpc = SupabaseClient["rpc"];
export const STAFF_REFUSED = "nxq-staff-refused";
// The staff member's own functions. Everything else is the business's and goes through the door.
const own = new Set(["staff_do", "my_staff_access", "staff_leave"]);
// Newer functions that may not be on the staff list yet. Their page then asks the older way, so nobody is told their role is not enough.
const mayBeMissing = new Set(["get_my_commerce_orders_page", "get_my_commerce_order_numbers", "get_my_commerce_store_numbers"]);
const opened = new WeakSet<SupabaseClient>();

export function openStaffDoor(client: SupabaseClient, onRefused: (hint: string) => void) {
  if (opened.has(client)) return;
  opened.add(client);
  const direct = client.rpc.bind(client) as Rpc;
  client.rpc = ((name: string, args?: Record<string, unknown>) => {
    if (own.has(name)) return direct(name, args);
    const asked = direct("staff_do", { action: name, details: args ?? {} });
    const answer = asked.then.bind(asked) as typeof asked.then;
    // A page shows its own words when something fails. The reason "your role cannot do this" is told once, on top, by the staff side.
    asked.then = ((done, failed) => answer((result) => { const hint = result.error?.hint ?? ""; if (hint.startsWith("staff_") && !(hint === "staff_not_allowed" && mayBeMissing.has(name))) onRefused(hint); return result; }).then(done, failed)) as typeof asked.then;
    return asked;
  }) as Rpc;
}

export async function loadStaffAccess(client: SupabaseClient): Promise<StaffAccess | "paused" | null | "unknown"> {
  const result = await client.rpc("my_staff_access");
  return result.error ? "unknown" : readStaffAccess(result.data);
}

// ---- The invitation somebody opened ----
// Kept on this device until it is used, because a new login first has to confirm its email address.
const INVITE = "nxq-staff-invite";
const looksRight = (code: string) => /^[A-Za-z0-9]{20,100}$/.test(code);

export function takeInviteFromAddress(hash: string): string {
  const code = new URLSearchParams(hash.replace(/^#/, "")).get("invite") ?? "";
  if (!looksRight(code)) return keptInvite();
  try { window.localStorage.setItem(INVITE, code); } catch { /* works as long as this page stays open */ }
  return code;
}
export function keptInvite(): string { try { const code = window.localStorage.getItem(INVITE) ?? ""; return looksRight(code) ? code : ""; } catch { return ""; } }
export function dropInvite() { try { window.localStorage.removeItem(INVITE); } catch { /* nothing was kept */ } }

/** The person is signed in and takes the invitation. The database's own sentences are written for people, so they are shown. */
export async function acceptInvite(client: SupabaseClient, userId: string, code: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const result = await client.rpc("accept_staff_invite", { target_code: code });
  if (result.error) return { ok: false, message: result.error.code === "P0001" ? result.error.message : "The invitation could not be used right now. Please try again." };
  dropInvite();
  markStaff(userId);
  return { ok: true };
}

/** After a login that is neither the owner nor a client: is this person staff, or about to be? */
export async function openAsStaff(client: SupabaseClient, userId: string): Promise<{ open: boolean; message: string }> {
  const access = await loadStaffAccess(client);
  if (access === "unknown") return { open: false, message: "We could not check your access right now. Please try again." };
  if (access) { markStaff(userId); return { open: true, message: "" }; }
  const code = keptInvite();
  if (!code) return { open: false, message: "" };
  const taken = await acceptInvite(client, userId, code);
  return taken.ok ? { open: true, message: "" } : { open: false, message: taken.message };
}
