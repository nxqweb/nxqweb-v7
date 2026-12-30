// Staff logins: more than one login for a client's business, each with a role. The ONE switch. It is OFF until the owner says yes to it; the database part is migration 348 (was draft 76).
// Order: apply migration 348, set this to true and publish the site, then the owner types how many logins each plan includes on /owner/billing. Until that last step every plan has 0 and nobody can be invited.
// Kept free of other imports, so App.tsx can ask without loading anything.
export const staffLoginsOn = false;

// A staff login is remembered on this device (only its id), so the portal opens the staff side straight away and a main account is never asked anything extra.
// It decides what is drawn, never what is allowed: the database checks every single request.
const KEY = "nxq-staff-login";
export const staffMark = (): string => { try { return staffLoginsOn ? window.localStorage.getItem(KEY) ?? "" : ""; } catch { return ""; } };
export function markStaff(userId: string) { try { window.localStorage.setItem(KEY, userId); } catch { /* private mode: they log in again next time */ } }
export function unmarkStaff() { try { window.localStorage.removeItem(KEY); } catch { /* nothing was kept */ } }
// Is this connection a staff login's? Functions outside the database are closed to staff, so a page can skip a call that would only be refused.
const staffSide = new WeakSet<object>();
export const markStaffSide = (client: object) => { staffSide.add(client); };
export const isStaffSide = (client: object) => staffSide.has(client);
