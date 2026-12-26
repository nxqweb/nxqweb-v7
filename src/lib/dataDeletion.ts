import { enterCode, mySteps, passwordIsRight } from "./twoStep";
import { supabase } from "./supabaseClient";

// "Delete my data". The database (docs/drafts/migrations/64_delete_my_data.sql) wants a password or code from the last ten minutes, gives 30 days to change one's mind,
// and never erases a client who still pays.
export async function needsCode(): Promise<boolean> { return Boolean((await mySteps())?.length); }

export async function askForDeletion(proof: string, withCode: boolean): Promise<{ eraseAfter: string | null } | { problem: string }> {
  const sorry = { problem: "We could not take your request right now. Please try again." };
  if (!supabase) return sorry;
  if (withCode) {
    const wrong = await enterCode(proof);
    if (wrong) return { problem: wrong };
  } else {
    const email = (await supabase.auth.getUser()).data.user?.email;
    if (!email || !(await passwordIsRight(email, proof))) return { problem: "That password did not match. Please try again." };
  }
  const asked = await supabase.rpc("confirm_current_account_deletion");
  if (!asked.error) return { eraseAfter: (asked.data as { erase_after: string }).erase_after };
  if (asked.error.code !== "PGRST202") return asked.error.message.startsWith("An owner account") ? { problem: asked.error.message } : sorry;
  // The database update is not in yet: hand the request to the team instead.
  const sent = await supabase.rpc("submit_current_account_data_request", { target_request_type: "delete", target_scope: { source: "client_security_privacy_center" } });
  return sent.error ? sorry : { eraseAfter: null };
}
