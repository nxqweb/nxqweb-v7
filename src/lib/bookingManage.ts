// Visitor "manage my booking" (draft 31): look up a request by code and email, and cancel it. Nothing here confirms, charges or messages anyone.
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseLookup, type ManageLookup } from "./bookingManageRules";

export type ManageApi = {
  lookup: (slug: string, code: string, email: string) => Promise<ManageLookup>;
  cancel: (slug: string, code: string, email: string) => Promise<void>;
};

export function createManageApi(client: SupabaseClient): ManageApi {
  return {
    async lookup(slug, code, email) {
      const result = await client.rpc("lookup_my_public_booking", { p_slug: slug, p_code: code, p_email: email });
      if (result.error) throw new Error(result.error.message);
      return parseLookup(result.data);
    },
    async cancel(slug, code, email) {
      const result = await client.rpc("cancel_my_public_booking", { p_slug: slug, p_code: code, p_email: email });
      if (result.error) throw new Error(result.error.message);
    },
  };
}
