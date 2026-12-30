// The owner's "Set up the phone side" button (docs/drafts/functions/receptionist-call-webhook/prepare.ts). OFF until draft 60 is applied and that function is deployed.
export const phoneSetupOn: boolean = false;

const reasons: Record<string, string> = {
  owner_only: "Only the owner can do this. Log in as the owner and try again.",
  phone_key_missing: "The phone company's key is not in yet. Put it in Supabase, Edge Functions, Secrets, and press again.",
  ai_key_missing: "The Claude key for calls is not in yet. Put it in Supabase, Edge Functions, Secrets, and press again.",
  phone_key: "The phone company did not accept its key. Make a new one there, replace it, and press again.",
  ai_key: "The phone company did not take the Claude key. Check that it was pasted whole, and press again.",
  no_claude: "The phone company offers no small Claude model right now. Nothing was changed. Tell Claude about it.",
  company: "The phone company did not finish this. Please try again in a minute.",
};
export function phoneSetupResult(data: unknown): { ok: boolean; text: string } {
  const answer = (data && typeof data === "object" ? data : {}) as { ok?: unknown; reason?: unknown };
  if (answer.ok === true) return { ok: true, text: "The phone side is set up. Now point your number at \"Terium receptionist\" at the phone company." };
  const reason = String(answer.reason ?? "");
  return { ok: false, text: Object.hasOwn(reasons, reason) ? reasons[reason] : "That did not work. Please try again in a minute." };
}
// The day it was last set up, "" when never (or before the database knows about it).
export function phoneSetupDay(saved: unknown): string {
  const at = saved && typeof saved === "object" ? Date.parse(String((saved as { preparedAt?: unknown }).preparedAt ?? "")) : NaN;
  return Number.isFinite(at) ? new Date(at).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "";
}
