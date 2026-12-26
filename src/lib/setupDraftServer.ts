// Draft 35: the unfinished setup sheet is saved to the client's account, so it comes back on any device. Two signed-in client functions only;
// no direct table access. The signature and agreement are never sent (the draft type does not have them, and the server strips them too).
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseDraft, serializeDraft, type BriefDraft } from "./websiteBrief.ts";

export type ServerDraft = { draft: BriefDraft; savedAt: number | null };

export async function loadServerDraft(client: SupabaseClient): Promise<ServerDraft> {
  const result = await client.rpc("get_my_setup_draft");
  if (result.error) throw new Error(result.error.message);
  const data = result.data && typeof result.data === "object" ? (result.data as Record<string, unknown>) : {};
  const at = typeof data.updated_at === "string" ? Date.parse(data.updated_at) : NaN;
  return { draft: parseDraft(JSON.stringify(data.draft ?? {})), savedAt: Number.isFinite(at) ? at : null };
}

export async function saveServerDraft(client: SupabaseClient, draft: BriefDraft): Promise<number | null> {
  const result = await client.rpc("save_my_setup_draft", { p_draft: JSON.parse(serializeDraft(draft)) });
  if (result.error) throw new Error(result.error.message);
  const data = result.data && typeof result.data === "object" ? (result.data as Record<string, unknown>) : {};
  const at = typeof data.updated_at === "string" ? Date.parse(data.updated_at) : NaN;
  return Number.isFinite(at) ? at : null;
}
