// The one way a function opens the database. It is Supabase's own createClient, plus one thing: a call that is turned away because the pass is a second too new is sent again
// (patient-fetch.mjs says why). A test fails when a function takes createClient from the library itself.
import { createClient as openClient } from "npm:@supabase/supabase-js@2";
import { patientFetch } from "./patient-fetch.mjs";

export type { SupabaseClient } from "npm:@supabase/supabase-js@2";

export const createClient = ((url: string, key: string, options: { global?: Record<string, unknown> } = {}) =>
  openClient(url, key, { ...options, global: { fetch: patientFetch(), ...options.global } })) as unknown as typeof openClient;
