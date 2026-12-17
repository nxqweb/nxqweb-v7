// Pure rules for the booking staff list (draft 30). No database calls here, so this file is safe to ship before the draft is promoted.
export const staffNameMin = 2;
export const staffNameMax = 60;
export const staffListMax = 50;

export type StaffMember = { id: string; staffKey: string; displayName: string; status: "active" | "inactive" };

// Trims and collapses spaces; returns the cleaned name, or null when it is not 2 to 60 characters.
export function cleanStaffName(value: unknown): string | null {
  const t = String(value ?? "").replace(/\s+/g, " ").trim();
  return t.length >= staffNameMin && t.length <= staffNameMax ? t : null;
}

// Reads the owner list answer. Junk rows are dropped; anything that is not a list gives an empty list.
export function parseStaffList(data: unknown): StaffMember[] {
  if (!Array.isArray(data)) return [];
  const out: StaffMember[] = [];
  for (const row of data) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    if (typeof r.id !== "string" || !r.id || typeof r.display_name !== "string" || !r.display_name) continue;
    out.push({ id: r.id, staffKey: typeof r.staff_key === "string" ? r.staff_key : "", displayName: r.display_name, status: r.status === "active" ? "active" : "inactive" });
  }
  return out;
}

export function friendlyStaffError(message: string | null | undefined): string {
  const t = String(message ?? "");
  if (/already on your list/i.test(t)) return "That name is already on your list.";
  if (/2 to 60/i.test(t)) return `Use a name of ${staffNameMin} to ${staffNameMax} characters.`;
  if (/up to 50/i.test(t)) return `You can list up to ${staffListMax} people.`;
  if (/upcoming appointments/i.test(t)) return "This person has upcoming appointments. Cancel or move them first, then pause them.";
  if (/not found/i.test(t)) return "That person was not found. Reload the page and try again.";
  if (/Set up booking first/i.test(t)) return "Set up booking first.";
  return "That could not be saved right now. Please try again shortly.";
}
