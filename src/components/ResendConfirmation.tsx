import { useId, useState } from "react";
import { authBotCheck } from "../lib/botCheck";
import { authReason } from "../lib/authMessages";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";

// "Send the confirmation email again". The answer is the same whether or not the email has an account, so nobody can use it to find out who our clients are.
export function ResendConfirmation({ startEmail = "" }: { startEmail?: string }) {
  const id = useId();
  const [email, setEmail] = useState(startEmail);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");
  const [error, setError] = useState("");

  async function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setDone("");
    setError("");
    if (!isSupabaseConfigured || !supabase) return setError("Email is temporarily unavailable. Please try again later.");
    if (!email.trim()) return setError("Enter the email you signed up with.");
    setBusy(true);
    const result = await supabase.auth.resend({ type: "signup", email: email.trim(), options: { ...(await authBotCheck()), emailRedirectTo: `${window.location.origin}/portal/login` } });
    setBusy(false);
    if (result.error) return setError(authReason(result.error, "We could not send the email right now. Please try again in a minute."));
    setDone("If that account still needs confirming, a new link is on its way. Look in your spam folder too.");
  }

  return (
    <form className="resend-confirmation" data-testid="resend-confirmation" onSubmit={send}>
      <label className="auth-label" htmlFor={id}>No email? We can send it again to:</label>
      <input autoComplete="email" className="auth-input" id={id} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" type="email" value={email} />
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      {done ? <div className="auth-success" role="status">{done}</div> : null}
      <button className="secondary-btn" disabled={busy} type="submit">{busy ? "Sending..." : "Send the link again"}</button>
    </form>
  );
}
