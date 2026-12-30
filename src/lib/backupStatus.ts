export type BackupHeartbeat = { status: string; last_success_at: string | null; last_error: string | null; metadata: { rows?: number; files_total?: number } | null };

// One honest sentence about the nightly backup. undefined = could not be read, null = it never ran.
export function backupLine(found: BackupHeartbeat | null | undefined, now: Date): { tone: "good" | "bad" | "waiting"; text: string } {
  if (found === undefined) return { tone: "waiting", text: "The backup status could not be read right now." };
  if (!found) return { tone: "waiting", text: "Not switched on yet. There is no automatic backup right now." };
  if (!found.last_success_at) return { tone: "bad", text: `No backup has worked so far. ${found.last_error ?? ""}`.trim() };
  const hours = (now.getTime() - new Date(found.last_success_at).getTime()) / 3_600_000;
  const when = new Date(found.last_success_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  if (hours > 26) return { tone: "bad", text: `The last complete backup is from ${when}. ${found.last_error ?? "Newer ones are missing."}` };
  return { tone: "good", text: `The last complete backup is from ${when}.` };
}
