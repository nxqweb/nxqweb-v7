// The client looks at the very first website before it goes online (draft 73). Until that is applied, or while the owner has it switched off, there is nothing to show.
export type SiteLook = { runId: string; state: "waiting" | "changes"; goesOnlineAt: string; previewUrl: string; roundsLeft: number; businessName: string };
export type SiteLookSettings = { askFirst: boolean; days: number; waiting: SiteLook[] };

const text = (value: unknown) => (typeof value === "string" ? value : "");
const safeUrl = (value: unknown) => { try { const url = new URL(text(value)); return url.protocol === "https:" ? url.href : ""; } catch { return ""; } };

export function siteLookFromRow(value: unknown): SiteLook | null {
  const row = (value ?? {}) as Record<string, unknown>;
  if (!text(row.run_id) || (row.state !== "waiting" && row.state !== "changes")) return null;
  return { runId: text(row.run_id), state: row.state, goesOnlineAt: text(row.goes_online_at), previewUrl: safeUrl(row.preview_url), roundsLeft: Math.max(0, Number(row.rounds_left) || 0), businessName: text(row.business_name) || "A client" };
}
export function siteLookSettingsFromRow(value: unknown): SiteLookSettings {
  const row = (value ?? {}) as Record<string, unknown>;
  return { askFirst: row.ask_first === true, days: Number(row.days) || 3, waiting: (Array.isArray(row.waiting) ? row.waiting : []).map(siteLookFromRow).filter((look) => look !== null) };
}
export const roundsLine = (left: number) => (left <= 0 ? "You have used your change rounds for now. Once your website is online you can ask for more changes any time." : left === 1 ? "You can ask for changes one more time before it goes online." : `You can ask for changes ${left} more times before it goes online.`);
