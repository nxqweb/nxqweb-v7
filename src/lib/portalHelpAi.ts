// Asks the AI helper, only for questions the prepared list has no sure answer to. Whatever goes wrong, the client gets the prepared answer or the way to a person, never an error.
import type { SupabaseClient } from "@supabase/supabase-js";

export type HelpAiAnswer = { kind: "answer"; text: string; topic: string | null } | { kind: "person" } | { kind: "none" };
const WAIT_MS = 25_000;

export function readHelpAnswer(value: unknown): HelpAiAnswer {
  const row = value && typeof value === "object" ? value as Record<string, unknown> : {};
  if (row.ok !== true) return { kind: "none" };
  if (row.kind === "person") return { kind: "person" };
  if (row.kind === "answer" && typeof row.text === "string" && row.text.trim()) return { kind: "answer", text: row.text.trim().slice(0, 1000), topic: typeof row.topic === "string" ? row.topic : null };
  return { kind: "none" };
}

export async function askHelpAi(client: SupabaseClient, question: string, earlier: string[]): Promise<HelpAiAnswer> {
  let timer = 0;
  try {
    const late = new Promise<HelpAiAnswer>((done) => { timer = window.setTimeout(() => done({ kind: "none" }), WAIT_MS); });
    const asked = client.functions.invoke("answer-portal-help", { body: { question, earlier: earlier.slice(-2) } }).then((result): HelpAiAnswer => (result.error ? { kind: "none" } : readHelpAnswer(result.data)));
    return await Promise.race([asked, late]);
  } catch { return { kind: "none" }; } finally { window.clearTimeout(timer); }
}
