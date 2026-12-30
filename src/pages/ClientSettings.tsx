import { useEffect, useState } from "react";
import { ArrowLeft, KeyRound, Mail, Moon, Save, Sun } from "lucide-react";
import { ClientPlanManagement } from "../components/ClientPlanManagement";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";
import { chooseTheme, currentTheme, type Theme } from "../lib/theme";
import { TwoStepCard } from "../components/TwoStepCard";
import { passwordIsRight } from "../lib/twoStep";
import { authReason } from "../lib/authMessages";

export function ClientSettings() {
  const [email, setEmail] = useState(""); const [newEmail, setNewEmail] = useState(""); const [newPassword, setNewPassword] = useState(""); const [confirmPassword, setConfirmPassword] = useState(""); const [currentPassword, setCurrentPassword] = useState(""); const [emailCurrentPassword, setEmailCurrentPassword] = useState("");
  const [theme, setTheme] = useState<Theme>(currentTheme);
  const [loading, setLoading] = useState(true); const [savingEmail, setSavingEmail] = useState(false); const [savingPassword, setSavingPassword] = useState(false); const [message, setMessage] = useState(""); const [error, setError] = useState("");

  useEffect(() => { void loadSettings(); }, []);
  // "Change plan" links end in #plan. The page draws itself after the browser looked for that spot, so it goes there itself.
  useEffect(() => { if (!loading && window.location.hash === "#plan") document.getElementById("plan")?.scrollIntoView(); }, [loading]);

  async function loadSettings() {
    setLoading(true); setError("");
    if (!isSupabaseConfigured || !supabase) { setError("Client settings are temporarily unavailable."); setLoading(false); return; }
    const sessionResult = await supabase.auth.getSession(); const session = sessionResult.data.session;
    if (!session) { window.location.replace("/portal/login"); return; }
    const currentEmail = session.user.email || ""; setEmail(currentEmail); setNewEmail(currentEmail);
    setLoading(false);
  }

  // Re-checks the CURRENT password before a sensitive change, so someone using an unlocked or stolen session
  // cannot change the email or password and lock the real owner out. It signs in as the same user only; a wrong
  // password changes nothing. Server-side enforcement (Supabase "secure password change") is a separate setting.
  async function confirmCurrentPassword(password: string) {
    if (!supabase) return false;
    if (!email || !password) { setError("Enter your current password to confirm it is you."); return false; }
    if (!(await passwordIsRight(email, password))) { setError("Your current password was not accepted. Nothing was changed."); return false; }
    return true;
  }

  async function updateEmail() {
    if (!supabase) return; const cleanEmail = newEmail.trim().toLowerCase();
    if (!cleanEmail || cleanEmail === email.toLowerCase()) { setError("Enter a different valid email address."); return; }
    setSavingEmail(true); setMessage(""); setError("");
    if (!(await confirmCurrentPassword(emailCurrentPassword))) { setSavingEmail(false); return; }
    const result = await supabase.auth.updateUser({ email: cleanEmail }, { emailRedirectTo: `${window.location.origin}/portal/login` }); setSavingEmail(false); setEmailCurrentPassword("");
    if (result.error) { setError(result.error.code === "email_exists" ? "We can't use that address. Check it, or try another one." : authReason(result.error, "Email could not be updated right now. Please try again.")); return; }
    setMessage(`Almost done. We sent a link to ${cleanEmail} and one to ${email}. Open both, then the new address is in place.`);
  }

  async function updatePassword() {
    if (!supabase) return;
    if (newPassword.length < 10) { setError("Use a password with at least 10 characters."); return; }
    if (newPassword !== confirmPassword) { setError("The password confirmation does not match."); return; }
    if (newPassword === currentPassword) { setError("Choose a new password that is different from your current one."); return; }
    setSavingPassword(true); setMessage(""); setError("");
    if (!(await confirmCurrentPassword(currentPassword))) { setSavingPassword(false); return; }
    const result = await supabase.auth.updateUser({ password: newPassword }); setSavingPassword(false); setCurrentPassword("");
    if (result.error) { setError(authReason(result.error, "Password could not be updated right now. Please try again.")); return; }
    setNewPassword(""); setConfirmPassword(""); setMessage("Password updated successfully.");
  }

  return (
    <main className="nxq-page"><section className="portal-shell">
      <div className="panel-title panel-title-row"><div className="panel-title"><Save size={22}/><div><h1>Settings</h1><p className="subtle">Your sign-in, how the portal looks, and your plan.</p></div></div><a className="icon-btn" href="/client"><ArrowLeft size={16}/> Back to portal</a></div>
      {error ? <div className="auth-error" role="alert">{error}</div> : null}{message ? <div className="auth-success" role="status">{message}</div> : null}{loading ? <div className="empty-state" role="status">Loading settings...</div> : null}
      {!loading ? <div className="owner-detail-grid">
        <section className="panel panel-wide"><div className="panel-title"><Mail size={20}/><div><h2>Email</h2><p className="subtle">Current login: {email || "Not available"}</p></div></div><label className="auth-label" htmlFor="client-settings-email">New email address</label><input className="auth-input" id="client-settings-email" type="email" value={newEmail} onChange={event => setNewEmail(event.target.value)} autoComplete="email"/><label className="auth-label" htmlFor="client-settings-email-current">Current password</label><input className="auth-input" id="client-settings-email-current" type="password" value={emailCurrentPassword} onChange={event => setEmailCurrentPassword(event.target.value)} autoComplete="current-password"/><button className="wide-btn" type="button" disabled={savingEmail} onClick={() => void updateEmail()}><Mail size={16}/> {savingEmail ? "Requesting change..." : "Change email"}</button></section>

        <section className="panel panel-wide"><div className="panel-title"><KeyRound size={20}/><div><h2>Password</h2><p className="subtle">Use at least 10 characters and avoid reused passwords.</p></div></div><div className="setup-form-grid"><label><span>Current password</span><input className="auth-input" type="password" value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} autoComplete="current-password"/></label><label><span>New password</span><input className="auth-input" type="password" value={newPassword} onChange={event => setNewPassword(event.target.value)} autoComplete="new-password"/></label><label><span>Confirm new password</span><input className="auth-input" type="password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} autoComplete="new-password"/></label></div><button className="wide-btn" type="button" disabled={savingPassword} onClick={() => void updatePassword()}><KeyRound size={16}/> {savingPassword ? "Updating password..." : "Change password"}</button></section>

        <TwoStepCard why="Optional, and a good idea: besides your password you type a code from an app on your phone or computer. A stolen password alone then opens nothing." />

        <section className="panel panel-wide"><div className="panel-title">{theme === "dark" ? <Moon size={20}/> : <Sun size={20}/>}<div><h2>Appearance</h2><p className="subtle">Light or dark, saved on this device.</p></div></div><button className="icon-btn" type="button" onClick={() => { const next = theme === "dark" ? "light" : "dark"; chooseTheme(next); setTheme(next); }}>{theme === "dark" ? <Sun size={16}/> : <Moon size={16}/>} Switch to {theme === "dark" ? "light" : "dark"} mode</button></section>

        <div id="plan"><ClientPlanManagement /></div>
        <p className="subtle settings-elsewhere">Looking for something else? <a href="/client/billing">Billing</a>, <a href="/client/notifications">Notifications</a>, <a href="/client/security-privacy">Security and privacy</a>, <a href="/client/files">Files</a>, <a href="/client/domain">Domain</a>.</p>
      </div> : null}
    </section></main>
  );
}
