// The two database keys, asked for in one place. Supabase is replacing its old pair (SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY) and switches the old pair off early 2027.
// The new ones arrive by themselves in every function as a list of named keys (SUPABASE_SECRET_KEYS, SUPABASE_PUBLISHABLE_KEYS) once they are made in the Supabase dashboard.
// Rule: a new key is used as soon as there is one, otherwise the old one. So nothing changes until the new keys exist, and the old pair can be switched off afterwards.
// How to switch, and what else has to change: docs/DATABASE_KEYS.md. A test fails when a function reads one of these settings by itself.
const read = (name: string) => Deno.env.get(name)?.trim() || "";

/** The key named "default", or the only one there is. A list that can't be read, or without a usable key, counts as no list. */
export function pickNamedKey(list: string, startsWith: string): string {
  if (!list) return "";
  let keys: unknown;
  try { keys = JSON.parse(list); } catch { return ""; }
  if (!keys || typeof keys !== "object" || Array.isArray(keys)) return "";
  const usable = (value: unknown): value is string => typeof value === "string" && value.trim().startsWith(startsWith);
  const named = (keys as Record<string, unknown>).default;
  if (usable(named)) return named.trim();
  const all = Object.values(keys).filter(usable);
  return all.length === 1 ? all[0].trim() : "";
}

/** The key that may do everything. "" when the server has none; it never leaves the server. */
export const serverKeyIfSet = () => pickNamedKey(read("SUPABASE_SECRET_KEYS"), "sb_secret_") || read("SUPABASE_SERVICE_ROLE_KEY");

export function serverKey(): string {
  const key = serverKeyIfSet();
  if (!key) throw new Error("Missing protected secret: SUPABASE_SECRET_KEYS or SUPABASE_SERVICE_ROLE_KEY");
  return key;
}

/** The public key: the same rights as any visitor. */
export function publicKey(): string {
  const key = pickNamedKey(read("SUPABASE_PUBLISHABLE_KEYS"), "sb_publishable_") || read("SUPABASE_ANON_KEY");
  if (!key) throw new Error("Missing protected secret: SUPABASE_PUBLISHABLE_KEYS or SUPABASE_ANON_KEY");
  return key;
}

/** Headers for a plain web request to Supabase. A new key is not a login token and is refused when it is sent as one, so it goes in `apikey` only. */
export const keyHeaders = (key: string): Record<string, string> => key.startsWith("sb_") ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` };
