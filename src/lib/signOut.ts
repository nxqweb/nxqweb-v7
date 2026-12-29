import { forgetHas } from "./portalStoreTab";
import { clearPendingReferral } from "./referralCode";
import { unmarkStaff } from "./staffConfig";
import { supabase } from "./supabaseClient";

// Signs out and goes to the sign-in page. A slow answer never keeps somebody waiting on a screen they wanted to leave.
export async function signOutToLogin(to = "/portal/login") {
  if (!supabase) return;
  clearPendingReferral();
  forgetHas();
  unmarkStaff();
  await Promise.race([
    supabase.auth.signOut(),
    new Promise((resolve) => window.setTimeout(resolve, 800)),
  ]);
  window.location.replace(to);
}
