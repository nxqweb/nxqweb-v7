// Pure rules for the visitor "pick a person" choice (drafts 30 and 32). No database calls, so it is safe to ship before the drafts are promoted.
export type PersonChoice = { staffKey: string; displayName: string };

// Reads the public list of active people. Junk rows and bad keys are dropped; duplicates by key are dropped; at most 50.
export function parsePublicStaff(rows: unknown): PersonChoice[] {
  if (!Array.isArray(rows)) return [];
  const seen = new Set<string>();
  const out: PersonChoice[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const key = typeof r.staff_key === "string" ? r.staff_key : "";
    const name = typeof r.display_name === "string" ? r.display_name.trim() : "";
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(key) || !name || seen.has(key)) continue;
    seen.add(key);
    out.push({ staffKey: key, displayName: name });
    if (out.length >= 50) break;
  }
  return out;
}

// "" means anyone. A key that is not on the list means anyone too, so a stale pick can never send a request for a person who is gone.
export function chosenPersonKey(picked: string, people: readonly PersonChoice[]): string {
  return people.some((p) => p.staffKey === picked) ? picked : "";
}
