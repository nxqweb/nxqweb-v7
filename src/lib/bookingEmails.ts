// Emails to the person who asked for an appointment, sent when the business answers (draft 72). Until that migration is applied every answer is "no", and the pages say what they always said.
import type { SupabaseClient } from "@supabase/supabase-js";

// on: the business wants it. working: emails are really being sent right now, so the pages may say so.
export type CustomerEmails = { on: boolean; working: boolean };
export type CustomerEmailsApi = { load: () => Promise<CustomerEmails | null>; save: (on: boolean) => Promise<CustomerEmails> };

const fromRow = (value: unknown): CustomerEmails => { const row = (value ?? {}) as Partial<CustomerEmails>; return { on: row.on === true, working: row.working === true }; };

export function createCustomerEmailsApi(client: SupabaseClient): CustomerEmailsApi {
  return {
    async load() { const result = await client.rpc("get_my_booking_customer_emails"); return result.error ? null : fromRow(result.data); },
    async save(on) { const result = await client.rpc("set_my_booking_customer_emails", { enabled_value: on }); if (result.error) throw new Error(result.error.message); return fromRow(result.data); },
  };
}
export const createCustomerEmailsReader = (client: SupabaseClient) => async (slug: string): Promise<boolean> => { const result = await client.rpc("get_public_booking_emails", { slug_value: slug }); return !result.error && result.data === true; };

// What the business reads before and after it answers somebody.
export const customerHearsIt = (emails: CustomerEmails | null, email: string): boolean => Boolean(emails?.on && emails.working && email.trim());
