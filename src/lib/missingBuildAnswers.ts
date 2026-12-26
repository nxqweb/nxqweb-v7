// An approved client whose build is waiting for an answer (draft migration 49). Until that migration is applied every read answers "nothing missing" and the cards stay hidden.
import type { SupabaseClient } from "@supabase/supabase-js";

// [what the client reads, what the owner reads]
const WORDS: Record<string, [string, string]> = {
  contact_name: ["your name", "contact name"], contact_email: ["your email", "email"], contact_phone: ["your business phone", "business phone"],
  business_type: ["your industry", "industry"], service_area: ["the town or area you work in", "town or service area"], services: ["your services", "services"],
  goals: ["what makes you different", "what makes them different"], desired_style: ["the style you like", "style"],
};
export const TYPED_HERE = ["contact_phone", "service_area"]; // the ones a client can fill in on the card itself

export function missingKeys(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((key): key is string => typeof key === "string" && key in WORDS) : [];
}
export function missingWords(keys: string[], owner = false) {
  const words = keys.map((key) => WORDS[key][owner ? 1 : 0]);
  return words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}` : words.join("");
}

export async function loadMyMissingAnswers(client: SupabaseClient): Promise<string[]> {
  const result = await client.rpc("get_my_missing_build_answers");
  return result.error ? [] : missingKeys(result.data);
}
export async function saveMyMissingAnswers(client: SupabaseClient, answers: { phone: string; area: string }): Promise<string[]> {
  const result = await client.rpc("save_my_missing_build_answers", { contact_phone_value: answers.phone.trim() || null, service_area_value: answers.area.trim() || null });
  if (result.error) throw new Error(/^(Enter a phone|Keep the area|Type the missing)/.test(result.error.message) ? result.error.message : "That could not be saved right now. Please try again.");
  return missingKeys(result.data);
}

export type StuckClient = { clientId: string; name: string; missing: string[] };
export async function loadStuckClients(client: SupabaseClient): Promise<StuckClient[]> {
  const result = await client.rpc("owner_clients_missing_build_answers");
  if (result.error || !Array.isArray(result.data)) return [];
  return (result.data as Record<string, unknown>[])
    .map((row) => ({ clientId: String(row.client_id ?? ""), name: String(row.business_name ?? "Client"), missing: missingKeys(row.missing_fields) }))
    .filter((row) => row.clientId && row.missing.length > 0);
}
