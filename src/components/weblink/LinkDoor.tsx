import { useState } from "react";
import { ArrowRight, Link2, UsersRound } from "lucide-react";
import { appConfig } from "../../lib/appConfig";
import { authLinkNote } from "../../lib/authLinkNote";
import { authReason } from "../../lib/authMessages";
import { authBotCheck } from "../../lib/botCheck";
import { signupTermsData, signupTermsProblem, termsVersion } from "../../lib/signupTerms";
import { isSupabaseConfigured, supabase } from "../../lib/supabaseClient";
import { SignupTerms } from "../SignupTerms";

/** Logging in, or making a login. Nothing here creates a Terium client: a company can use Web Link without a website. */
export function LinkDoor({ invited, onIn }: { invited: boolean; onIn: () => void }) {
  const [mode, setMode] = useState<"in" | "new" | "sent">(invited && authLinkNote !== "confirmed" ? "new" : "in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(authLinkNote === "expired" ? "That email link has run out or was already used. If you confirmed your email before, just log in." : "");
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  async function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const mail = email.trim();
    if (!isSupabaseConfigured || !supabase) { setError("Logging in is not possible right now. Please try again later."); return; }
    if (!mail || !password) { setError("Type your email address and a password."); return; }
    if (mode === "new" && password.length < 10) { setError("The password needs at least 10 characters."); return; }
    const terms = mode === "new" ? signupTermsProblem(agreed) : "";
    if (terms) { setError(terms); return; }
    setBusy(true); setError("");
    if (mode === "new") {
      const made = await supabase.auth.signUp({ email: mail, password, options: { ...(await authBotCheck()), emailRedirectTo: `${window.location.origin}/link`, data: signupTermsData(agreed) } });
      setBusy(false);
      if (made.error) setError(authReason(made.error, "We could not make the login right now. Please try again shortly."));
      else if (made.data.session) onIn(); else setMode("sent");
      return;
    }
    const found = await supabase.auth.signInWithPassword({ email: mail, password, options: await authBotCheck() });
    setBusy(false);
    if (found.error) setError(authReason(found.error, "We could not log you in right now. Please try again.")); else onIn();
  }
  return (
    <main className="nxq-page"><section className="portal-shell portal-auth-shell">
      <a className="badge" href="/">{appConfig.companyName} Web Link</a>
      {mode === "sent" ? (
        <div className="auth-card" data-testid="wl-sent" role="status"><div className="panel-title"><UsersRound size={22} /><h1>Check your email</h1></div><p className="subtle">We sent a link to {email.trim()}. Open it on this device, then log in here.{invited ? " Your invitation is kept until then." : ""}</p><button className="primary-btn auth-submit" onClick={() => { setMode("in"); setPassword(""); }} type="button">Log in <ArrowRight size={18} /></button></div>
      ) : (
        <form className="auth-card" data-testid="wl-door" noValidate onSubmit={(event) => void send(event)}>
          <div className="panel-title"><Link2 size={22} /><h1>{invited ? "You are invited" : mode === "new" ? "Make a login" : "Log in to Web Link"}</h1></div>
          <p className="subtle">{invited ? "Use the email address your invitation was made for." : "One shared page for every company on the same job: materials, crews and dates."}</p>
          {authLinkNote === "confirmed" && !error ? <div className="auth-success" role="status">Your email is confirmed. Log in to go on.</div> : null}
          {error ? <div className="auth-error" role="alert">{error}</div> : null}
          <label className="auth-label" htmlFor="wl-email">Email</label>
          <input autoComplete="email" className="auth-input" id="wl-email" onChange={(event) => setEmail(event.target.value)} type="email" value={email} />
          <label className="auth-label" htmlFor="wl-password">{mode === "new" ? "Choose a password" : "Password"}</label>
          <input autoComplete={mode === "new" ? "new-password" : "current-password"} className="auth-input" id="wl-password" onChange={(event) => setPassword(event.target.value)} placeholder={mode === "new" ? "At least 10 characters" : undefined} type="password" value={password} />
          {mode === "new" ? <SignupTerms agreed={agreed} disabled={busy} onChange={setAgreed} /> : null}
          <button className="primary-btn auth-submit" disabled={busy} type="submit">{busy ? "One moment..." : mode === "new" ? "Make my login" : "Log in"}<ArrowRight size={18} /></button>
          {mode === "new" ? <p className="auth-note">A login costs nothing, and no website is needed.{termsVersion() ? null : <> How we work and handle your data: <a href="/terms">Terms</a> and <a href="/privacy">Privacy</a>.</>}</p> : null}
          <p className="auth-note">{mode === "new" ? "Already have a login?" : "New here?"} <button className="icon-btn" onClick={() => { setMode(mode === "new" ? "in" : "new"); setError(""); }} type="button">{mode === "new" ? "Log in" : "Make a login"}</button></p>
          {mode === "in" ? <p className="auth-note"><a href="/portal/forgot-password">Forgot your password?</a></p> : null}
          {invited ? null : <p className="auth-note"><a href="/web-link">What is Web Link?</a></p>}
        </form>
      )}
    </section></main>
  );
}
