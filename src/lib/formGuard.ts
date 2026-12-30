// Asks the server "may this visitor send this form?" right before a public form is sent (booking, store order, store request).
// OFF until the check-public-form function is live (docs/drafts/functions/check-public-form/README.md). While off, and whenever the check cannot be
// reached, the form is sent exactly as before: a broken check must never cost a business a customer, and the database keeps its own limits.
import { botCheckToken } from "./botCheck";
import { supabase } from "./supabaseClient";
import { readGuardAnswer, type GuardAnswer } from "./formGuardRules";

export const formGuardOn = false;
const guardTimeoutMs = 6_000;

export async function checkPublicForm(kind: "booking" | "order" | "request", slug: string, trap = ""): Promise<GuardAnswer> {
  if (!formGuardOn || !supabase) return { allowed: true, pass: null };
  const challengeToken = await botCheckToken();
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), guardTimeoutMs);
  try {
    const result = await supabase.functions.invoke("check-public-form", { body: { kind, slug, trap, challenge_token: challengeToken }, signal: controller.signal });
    return readGuardAnswer(result.error ? null : result.data);
  } catch {
    return readGuardAnswer(null);
  } finally {
    window.clearTimeout(timer);
  }
}

// Sends the one-use pass along with the form. Without a pass the call is unchanged.
export function withFormPass<Call extends { setHeader: (name: string, value: string) => Call }>(call: Call, pass: string | null): Call {
  return pass ? call.setHeader("x-nxq-form-pass", pass) : call;
}
