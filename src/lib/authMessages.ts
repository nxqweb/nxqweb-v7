// Plain words for the reasons a sign-up, password or email call can fail. Anything unknown keeps a general sentence, and nothing here says whether an email has an account.
type AuthProblem = { code?: string; status?: number; message?: string } | null | undefined;

const TOO_OFTEN = "Too many tries in a short time. Please wait a few minutes and try again.";
const REASONS: Record<string, string> = {
  same_password: "That is the password you already had. Please choose a different one.",
  email_address_invalid: "That email address does not look right. Please check it.",
  validation_failed: "Something in the form does not look right. Please check your email address and password.",
  over_request_rate_limit: TOO_OFTEN,
  over_email_send_rate_limit: TOO_OFTEN,
  captcha_failed: "We could not check that you are a person. Please reload the page and try again.",
  signup_disabled: "New accounts are closed for the moment. Please contact us.",
  session_not_found: "This recovery link is not valid any more. Request a new one below.",
  session_expired: "This recovery link is not valid any more. Request a new one below.",
  invalid_credentials: "That email and password do not match. Check both, or reset your password below.",
  email_not_confirmed: "Your email is not confirmed yet. Open the link we sent you, or ask for a new one below.",
  request_timeout: "The server took too long to answer. Please try again.",
};

export function authReason(problem: AuthProblem, fallback: string): string {
  const code = problem?.code ?? "";
  if (code === "weak_password") {
    return /pwned|leaked|known|compromis/i.test(problem?.message ?? "")
      ? "That password has shown up in leaked lists on the internet, so it is not safe. Please choose another one."
      : "That password is too easy to guess. Make it longer, or mix letters, numbers and symbols.";
  }
  if (Object.hasOwn(REASONS, code)) return REASONS[code];
  return problem?.status === 429 ? TOO_OFTEN : fallback;
}
