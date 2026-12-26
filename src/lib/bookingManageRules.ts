// Pure rules for "manage my booking" (draft 31). No database calls, so this file is safe to ship before the draft is promoted.
export type ManageLookup =
  | { found: false }
  | { found: true; service: string; startsAt: string; timezone: string; statusLabel: string; canCancel: boolean };

// A request code looks like BOOK-ABCDEF123456. Typed in any case with stray spaces; returns the clean code or null.
export function cleanBookingCode(value: unknown): string | null {
  const t = String(value ?? "").replace(/\s+/g, "").toUpperCase();
  return /^BOOK-[A-Z0-9]{12}$/.test(t) ? t : null;
}

export function cleanBookingEmail(value: unknown): string | null {
  const t = String(value ?? "").trim();
  return t.length <= 254 && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(t) ? t : null;
}

export function parseLookup(data: unknown): ManageLookup {
  const r = data && typeof data === "object" ? (data as Record<string, unknown>) : null;
  if (!r || r.found !== true) return { found: false };
  if (typeof r.starts_at !== "string" || Number.isNaN(Date.parse(r.starts_at))) return { found: false };
  return {
    found: true,
    service: typeof r.service === "string" ? r.service : "",
    startsAt: r.starts_at,
    timezone: typeof r.timezone === "string" && r.timezone ? r.timezone : "UTC",
    statusLabel: typeof r.status_label === "string" && r.status_label ? r.status_label : "Unknown",
    canCancel: r.can_cancel === true,
  };
}

export function friendlyManageError(message: string | null | undefined): string {
  const t = String(message ?? "");
  if (/could not find that booking/i.test(t)) return "We could not find that booking. Check the code and the email you used.";
  if (/cannot be cancelled here/i.test(t)) return "This booking cannot be cancelled here. Please contact the business.";
  if (/already started/i.test(t)) return "This booking has already started. Please contact the business.";
  return "That could not be done right now. Please try again shortly.";
}
