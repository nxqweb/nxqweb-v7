// The rules of check-public-form, pure: every outside call is passed in, so scripts/test-form-guard.mjs runs the same code offline.
export const FORM_KINDS = ["booking", "order", "request"] as const;
export type FormKind = (typeof FORM_KINDS)[number];
export type Verdict = "ok" | "trap" | "failed_check";
export type CheckResult = { allowed?: boolean; known?: boolean; reason?: string; pass?: string };
export type Deps = {
  // null = no bot-check key is set up yet, so only the hidden box and the visitor limit apply
  verifyToken: ((token: string, address: string) => Promise<boolean>) | null;
  check: (input: { kind: FormKind; slug: string; address: string; verdict: Verdict }) => Promise<CheckResult>;
};
export type Answer = { status: number; body: { allowed: boolean; pass?: string; reason?: string; error?: string } };

export const MAX_BODY_BYTES = 8_192;
const MAX_TOKEN = 2_048;
const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

export async function checkPublicForm(payload: unknown, address: string, deps: Deps): Promise<Answer> {
  const body = payload && typeof payload === "object" && !Array.isArray(payload) ? payload as Record<string, unknown> : {};
  const kind = FORM_KINDS.find((k) => k === body.kind);
  const slug = text(body.slug, 120).toLowerCase();
  if (!kind || !slug) return { status: 400, body: { allowed: false, error: "Unknown form." } };

  let verdict: Verdict = "ok";
  if (text(body.trap, 500)) verdict = "trap";
  else if (deps.verifyToken) {
    const token = text(body.challenge_token, MAX_TOKEN + 1);
    if (!token || token.length > MAX_TOKEN) verdict = "failed_check";
    else {
      // The bot-check service being down must not close every shop: only a clear "no" stops a visitor. The visitor limit still applies.
      const passed = await deps.verifyToken(token, address).catch(() => true);
      if (!passed) verdict = "failed_check";
    }
  }

  const result = await deps.check({ kind, slug, address, verdict });
  if (result.allowed !== true) return { status: 200, body: { allowed: false, reason: result.reason === "too_many" ? "too_many" : "not_confirmed" } };
  return { status: 200, body: { allowed: true, ...(result.pass ? { pass: result.pass } : {}) } };
}
