// Owner staff list for booking (draft 30). Four owner-only functions; nothing here confirms, charges or messages anyone.
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseStaffList, type StaffMember } from "./bookingStaffRules";

export type StaffApi = {
  load: () => Promise<StaffMember[]>;
  add: (name: string) => Promise<void>;
  rename: (id: string, name: string) => Promise<void>;
  setStatus: (id: string, status: "active" | "inactive") => Promise<void>;
};

export function createStaffApi(client: SupabaseClient): StaffApi {
  const fail = (error: { message: string } | null) => { if (error) throw new Error(error.message); };
  return {
    async load() {
      const result = await client.rpc("get_my_booking_staff");
      fail(result.error);
      return parseStaffList(result.data);
    },
    async add(name) { fail((await client.rpc("add_my_booking_staff", { p_name: name })).error); },
    async rename(id, name) { fail((await client.rpc("rename_my_booking_staff", { p_id: id, p_name: name })).error); },
    async setStatus(id, status) { fail((await client.rpc("set_my_booking_staff_status", { p_id: id, p_status: status })).error); },
  };
}
