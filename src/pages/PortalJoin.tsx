import { useEffect, useState } from "react";
import { ArrowRight, UsersRound } from "lucide-react";
import { appConfig } from "../lib/appConfig";
import { authReason } from "../lib/authMessages";
import { authBotCheck } from "../lib/botCheck";
import { rememberSignupEmail } from "../lib/signupEmail";
import { staffLoginsOn } from "../lib/staffConfig";
import { acceptInvite, takeInviteFromAddress } from "../lib/staffDoor";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";

// Where an invitation link leads (/portal/join#invite=...). A new person makes a login of their own here; somebody who has one logs in. No business is created: the sign-up says nothing about one.
export function PortalJoin() {
  const [code] = useState(() => (staffLoginsOn ? takeInviteFromAddress(window.location.hash) : ""));
  const [user, setUser] = useState<{ id: string; email: string } | null | undefined>(undefined);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (window.location.hash) window.history.replaceState(null, "", window.location.pathname); // the code is kept, the address can be shown to anybody
    if (!staffLoginsOn || !supabase) { setUser(null); return; }
    void supabase.auth.getSession().then((result) => { const found = result.data.session?.user; setUser(found ? { id: found.id, email: found.email ?? "" } : null); }, () => setUser(null));
  }, []);

  async function join() {
    if (!supabase || !user) return;
    setBusy(true); setError("");
    const taken = await acceptInvite(supabase, user.id, code);
    if (taken.ok) { window.location.href = "/client"; return; }
    setBusy(false); setError(taken.message);
  }
  async function other() { if (supabase) await supabase.auth.signOut(); setUser(null); setError(""); }

  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const mail = email.trim();
    setError("");
    if (!isSupabaseConfigured || !supabase) { setError("Account creation is temporarily unavailable. Please try again later."); return; }
    if (!mail || !password) { setError("Enter your email and create a password."); return; }
    if (password.length < 10) { setError("Password must be at least 10 characters."); return; }
    setBusy(true);
    const result = await supabase.auth.signUp({ email: mail, password, options: { ...(await authBotCheck()), emailRedirectTo: `${window.location.origin}/portal/login` } });
    setBusy(false);
    if (result.error) { setError(authReason(result.error, "We could not create the login right now. Check your details or try again shortly.")); return; }
    rememberSignupEmail(mail);
    window.location.href = "/portal/check-email";
  }

  return (
    <main className="nxq-page">
      <section className="portal-shell portal-auth-shell">
        <a className="badge" href="/portal">{appConfig.productName} Portal</a>
        {!code ? (
          <div className="auth-card" data-testid="join-no-code">
            <div className="panel-title"><UsersRound size={22} /><h1>Join a team</h1></div>
            <p className="subtle">This page needs the full invitation link. Ask the business that invited you to send it again.</p>
            <p className="auth-note">Already on a team? <a href="/portal/login">Log in</a></p>
          </div>
        ) : user === undefined ? <div className="auth-card" role="status">Loading...</div> : user ? (
          <div className="auth-card" data-testid="join-signed-in">
            <div className="panel-title"><UsersRound size={22} /><h1>Join the team</h1></div>
            <p className="subtle">You are logged in as {user.email}. The invitation works only with the email address it was made for.</p>
            {error ? <div className="auth-error" role="alert">{error}</div> : null}
            <button className="primary-btn auth-submit" disabled={busy} onClick={() => void join()} type="button">{busy ? "Joining..." : "Accept the invitation"}<ArrowRight size={18} /></button>
            <p className="auth-note"><button className="icon-btn" disabled={busy} onClick={() => void other()} type="button">Use another login</button></p>
          </div>
        ) : (
          <form className="auth-card" onSubmit={(event) => void create(event)}>
            <div className="panel-title"><UsersRound size={22} /><h1>Join the team</h1></div>
            <p className="subtle">Make your own login with the email address your invitation was sent to. After you confirm the address, log in on this device and you are on the team.</p>
            {error ? <div className="auth-error" role="alert">{error}</div> : null}
            <label className="auth-label" htmlFor="join-email">Email</label>
            <input autoComplete="email" className="auth-input" id="join-email" onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" type="email" value={email} />
            <label className="auth-label" htmlFor="join-password">Choose a password</label>
            <input autoComplete="new-password" className="auth-input" id="join-password" minLength={10} onChange={(event) => setPassword(event.target.value)} placeholder="At least 10 characters" type="password" value={password} />
            <button className="primary-btn auth-submit" disabled={busy} type="submit">{busy ? "Creating your login..." : "Create my login"}<ArrowRight size={18} /></button>
            <p className="auth-note">Already have a login? <a href="/portal/login">Log in</a>, and the invitation is used by itself.</p>
          </form>
        )}
      </section>
    </main>
  );
}
