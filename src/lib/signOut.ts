import { forgetHas } from "./portalStoreTab";
import { clearPendingReferral } from "./referralCode";
import { supabase } from "./supabaseClient";

// Signs out and goes to the sign-in page. A slow answer never keeps somebody waiting on a screen they wanted to leave.
export async function signOutToLogin() {
  if (!supabase) return;
  clearPendingReferral();
  forgetHas();
  await Promise.race([
    supabase.auth.signOut(),
    new Promise((resolve) => window.setTimeout(resolve, 800)),
  ]);
  window.location.replace("/portal/login");
}
