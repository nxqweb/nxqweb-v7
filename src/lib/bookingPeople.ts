// The public list of people a visitor may pick (draft 30 function get_public_booking_staff). Read only.
import type { SupabaseClient } from "@supabase/supabase-js";
import { parsePublicStaff, type PersonChoice } from "./bookingPeopleRules";

export function createPeopleReader(client: Pick<SupabaseClient, "rpc">) {
  return async function people(slug: string): Promise<PersonChoice[]> {
    const result = await client.rpc("get_public_booking_staff", { p_slug: slug });
    if (result.error) throw new Error(result.error.message);
    return parsePublicStaff(result.data);
  };
}
