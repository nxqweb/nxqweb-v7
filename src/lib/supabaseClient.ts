import "./authLinkNote"; // must stay first: it reads the email link in the address before the client below clears it
import { createClient } from "@supabase/supabase-js";
import { patientFetch } from "../../supabase/functions/_shared/patient-fetch.mjs";

const rawSupabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const rawSupabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

const supabaseUrl = rawSupabaseUrl?.trim();
const supabaseAnonKey = rawSupabaseAnonKey?.trim();

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl!, supabaseAnonKey!, { global: { fetch: patientFetch() } }) // a page opened right after signing in must not fail because the login is a second too new
  : null;
