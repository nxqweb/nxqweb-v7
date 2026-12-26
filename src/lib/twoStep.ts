import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { authBotCheck } from "./botCheck";
import { supabase } from "./supabaseClient";

// Two-step login with an authenticator app. The database and the server functions refuse a session that skipped the second step (draft migration 63,
// supabase/functions/_shared/two-step.ts); this file only asks for the code at the right moment.
export type Step = { id: string; name: string; since: string };
type FactorRow = { id: string; status: string; factor_type: string; friendly_name?: string; created_at: string };

export function finishedSteps(factors: FactorRow[]): Step[] {
  return factors.filter((factor) => factor.status === "verified" && factor.factor_type === "totp")
    .map((factor) => ({ id: factor.id, name: factor.friendly_name || "Authenticator app", since: factor.created_at }));
}
export const cleanCode = (typed: string) => typed.replace(/\D/g, "").slice(0, 6);

// True when this session still owes the code. If it cannot be told, the page opens and the server decides.
export async function owesCode(client: SupabaseClient | null = supabase): Promise<boolean> {
  try {
    const level = await client?.auth.mfa.getAuthenticatorAssuranceLevel();
    return level?.data?.nextLevel === "aal2" && level.data.currentLevel !== "aal2";
  } catch { return false; }
}

export async function mySteps(): Promise<Step[] | null> {
  const list = await supabase?.auth.mfa.listFactors();
  return !list || list.error ? null : finishedSteps(list.data.all as FactorRow[]);
}

export function codeProblem(problem: { code?: string; status?: number } | null | undefined): string {
  if (problem?.code === "mfa_verification_failed") return "That code did not match. Wait for the next one in your app and try again.";
  if (problem?.code === "mfa_challenge_expired") return "That took a little too long. Enter the newest code from your app.";
  if (problem?.code === "mfa_factor_name_conflict") return "There is already a step with that name. Reload the page and try again.";
  if (problem?.code === "too_many_enrolled_mfa_factors") return "You have as many login steps as an account can have. Remove one first.";
  if (problem?.code === "mfa_totp_enroll_not_enabled" || problem?.code === "mfa_totp_verify_not_enabled") return "Two-step login is not switched on yet. Please try again later.";
  if (problem?.status === 429) return "Too many tries in a short time. Please wait a few minutes and try again.";
  return "We could not check that code right now. Please try again.";
}

// Tries the code on every app the person has set up, so a second phone works without choosing it first.
export async function enterCode(code: string): Promise<string> {
  const steps = await mySteps();
  if (!supabase || !steps?.length) return codeProblem(null);
  let problem = "";
  for (const step of steps) {
    const answer = await supabase.auth.mfa.challengeAndVerify({ factorId: step.id, code });
    if (!answer.error) return "";
    problem = codeProblem(answer.error);
    if (answer.error.code !== "mfa_verification_failed") break;
  }
  return problem;
}

export async function startStep(name: string): Promise<{ id: string; picture: string; key: string } | { problem: string }> {
  if (!supabase) return { problem: codeProblem(null) };
  // A setup that was started and left open would block the new one.
  const list = await supabase.auth.mfa.listFactors();
  for (const factor of (list.data?.all ?? []) as FactorRow[]) if (factor.status !== "verified") await supabase.auth.mfa.unenroll({ factorId: factor.id });
  const made = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: name, issuer: "Terium" });
  return made.error ? { problem: codeProblem(made.error) } : { id: made.data.id, picture: made.data.totp.qr_code, key: made.data.totp.secret };
}

export async function finishStep(id: string, code: string): Promise<string> {
  const answer = await supabase?.auth.mfa.challengeAndVerify({ factorId: id, code });
  return !answer || answer.error ? codeProblem(answer?.error) : "";
}

export async function removeStep(id: string): Promise<boolean> {
  const gone = await supabase?.auth.mfa.unenroll({ factorId: id });
  if (!gone || gone.error) return false;
  await supabase?.auth.refreshSession();
  return true;
}

// Is this really the person's password? With two-step login the check runs beside the session, because a fresh password login would throw the session back to
// "password only" and the change that follows would be refused.
export async function passwordIsRight(email: string, password: string): Promise<boolean> {
  if (!supabase) return false;
  const level = await supabase.auth.mfa.getAuthenticatorAssuranceLevel().catch(() => null);
  const beside = level?.data?.currentLevel === "aal2";
  const checker = beside
    ? createClient(import.meta.env.VITE_SUPABASE_URL.trim(), import.meta.env.VITE_SUPABASE_ANON_KEY.trim(), { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "nxq-password-check" } })
    : supabase;
  const check = await checker.auth.signInWithPassword({ email, password, options: await authBotCheck() });
  if (beside && !check.error) await checker.auth.signOut({ scope: "local" });
  return !check.error && Boolean(check.data.user);
}
