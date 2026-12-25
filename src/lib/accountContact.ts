import { supabase } from "./supabaseClient";

// OFF until draft 61 (docs/drafts/migrations/61_my_contact_details.sql) is a real, applied migration: the database does not let a client change their own row yet.
// While it is off the Account page shows the details and says how to have them changed.
export const contactEditOn = false as boolean;

export async function saveContact(name: string, phone: string): Promise<boolean> {
  if (!supabase || !contactEditOn) return false;
  const result = await supabase.rpc("update_my_contact_details", { new_contact_name: name.trim(), new_contact_phone: phone.trim() });
  return !result.error;
}
