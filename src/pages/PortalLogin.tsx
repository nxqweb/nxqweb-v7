import { useEffect, useEffectEvent, useState } from "react";
import { ArrowRight, LockKeyhole } from "lucide-react";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";
import { authBotCheck } from "../lib/botCheck";
import { appConfig } from "../lib/appConfig";
import { authLinkNote } from "../lib/authLinkNote";
import { authReason } from "../lib/authMessages";
import { takeReturnPage } from "../lib/returnPage";
import { TwoStepCode } from "../components/TwoStepCode";
import { owesCode } from "../lib/twoStep";
import { staffLoginsOn, unmarkStaff } from "../lib/staffConfig";
import { openAsStaff } from "../lib/staffDoor";
import { webLinkOn } from "../lib/webLinkConfig";
import { belongsToLink } from "../lib/webLinkApi";
import { ResendConfirmation } from "../components/ResendConfirmation";

export function PortalLogin() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [linkNote, setLinkNote] = useState(authLinkNote);
  const [needsConfirming, setNeedsConfirming] = useState(authLinkNote === "expired" || authLinkNote === "failed");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [codeFor, setCodeFor] = useState("");

  // The link in the confirmation email signs the person in already, so asking for the password again would be one step for nothing.
  const openAfterConfirming = useEffectEvent(async () => {
    const userId = (await supabase?.auth.getSession())?.data.session?.user.id;
    if (!userId) return;
    if (await owesCode()) setCodeFor(userId); else await openPortal(userId);
  });
  useEffect(() => { if (authLinkNote === "confirmed") void openAfterConfirming(); }, []);

  async function handleLogin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmedEmail = email.trim();

    setStatusMessage("");
    setErrorMessage("");
    setLinkNote("");

    if (!isSupabaseConfigured || !supabase) {
      setErrorMessage("Portal access is temporarily unavailable. Please try again later.");
      return;
    }

    if (!trimmedEmail || !password) {
      setErrorMessage("Enter your email and password.");
      return;
    }

    setIsSubmitting(true);

    const { data, error } = await supabase.auth.signInWithPassword({
      email: trimmedEmail,
      password,
      options: await authBotCheck(),
    });

    if (error || !data.user) {
      setIsSubmitting(false);
      setErrorMessage(authReason(error, "We could not log you in right now. Please try again."));
      if (error?.code === "email_not_confirmed") setNeedsConfirming(true);
      return;
    }

    if (await owesCode()) {
      setIsSubmitting(false);
      setCodeFor(data.user.id);
      return;
    }
    await openPortal(data.user.id);
  }

  async function openPortal(userId: string) {
    if (!supabase) return;
    setIsSubmitting(true);
    unmarkStaff();
    const ownerResult = await supabase
      .from("owner_users")
      .select("id")
      .eq("auth_user_id", userId)
      .maybeSingle();

    if (ownerResult.error) {
      setIsSubmitting(false);
      await supabase.auth.signOut();
      setErrorMessage("We could not verify portal access right now. Please try again.");
      return;
    }

    if (ownerResult.data) {
      setStatusMessage("Owner account verified. Opening the Owner Portal...");
      window.location.href = takeReturnPage("owner");
      return;
    }

    const clientResult = await supabase
      .from("clients")
      .select("id, business_name")
      .eq("auth_user_id", userId)
      .maybeSingle();

    setIsSubmitting(false);

    if (clientResult.error) {
      await supabase.auth.signOut();
      setErrorMessage("We could not verify client access right now. Please try again.");
      return;
    }

    if (clientResult.data) {
      setStatusMessage("Client account verified. Opening your client portal...");
      window.location.href = takeReturnPage("client");
      return;
    }

    const staff = staffLoginsOn ? await openAsStaff(supabase, userId) : null;
    if (staff?.open) {
      setStatusMessage("Welcome. Opening your team's portal...");
      window.location.href = takeReturnPage("client");
      return;
    }

    if (webLinkOn && !staff?.message && await belongsToLink(supabase)) { window.location.href = "/link"; return; }

    await supabase.auth.signOut();
    setErrorMessage(
      staff?.message ||
      `This login exists, but it is not linked to a ${appConfig.companyName} owner or client profile yet.${staffLoginsOn ? " If a business invited you, open their invitation link on this device first." : ""}`
    );
  }

  if (codeFor) return <TwoStepCode onDone={() => { const userId = codeFor; setCodeFor(""); void openPortal(userId); }} />;

  return (
    <main className="nxq-page">
      <section className="portal-shell portal-auth-shell">
        <a className="badge" href="/portal">
          {appConfig.productName} Portal
        </a>

        <form className="auth-card" onSubmit={handleLogin}>
          <div className="panel-title">
            <LockKeyhole size={22} />
            <h1>Log in</h1>
          </div>

          <p className="subtle">
            Everyone uses this same portal login. Owner accounts open the Owner
            Portal, and client accounts open their own Client Portal.
          </p>

          {linkNote === "confirmed" ? <div className="auth-success" role="status" data-testid="email-confirmed">Your email is confirmed. Log in to open your portal.</div> : null}
          {linkNote === "halfway" ? <div className="auth-success" role="status" data-testid="email-halfway">That is one of two. We also sent a link to your other inbox: open that one too, then your new email address is in place. Until then you log in with the old one.</div> : null}
          {linkNote === "changed" ? <div className="auth-success" role="status" data-testid="email-changed">Your new email address is in place. Use it to log in from now on.</div> : null}
          {linkNote === "expired" ? <div className="auth-error" role="alert" data-testid="link-expired">That email link has run out or was already used. If you confirmed your email before, just log in. If not, ask for a new link below.</div> : null}
          {linkNote === "failed" ? <div className="auth-error" role="alert" data-testid="link-failed">That email link did not work. Try to log in, or ask for a new link below.</div> : null}
          {errorMessage ? <div className="auth-error" role="alert">{errorMessage}</div> : null}
          {statusMessage ? <div className="auth-success" role="status">{statusMessage}</div> : null}

          <label className="auth-label" htmlFor="email">
            Email
          </label>
          <input
            autoComplete="email"
            className="auth-input"
            id="email"
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@example.com"
            type="email"
            value={email}
          />

          <label className="auth-label" htmlFor="password">
            Password
          </label>
          <input
            autoComplete="current-password"
            className="auth-input"
            id="password"
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Enter your password"
            type="password"
            value={password}
          />

          <button className="primary-btn auth-submit" disabled={isSubmitting} type="submit">
            {isSubmitting ? "Checking access..." : "Log in to portal"}
            <ArrowRight size={18} />
          </button>

          <p className="auth-note">
            <a href="/portal/forgot-password">Forgot your password?</a>
          </p>

          <p className="auth-note">
            Need client access? <a href="/portal/signup">Create an account</a>
          </p>
        </form>
        {needsConfirming ? <div className="auth-card"><ResendConfirmation startEmail={email} /></div> : null}
      </section>
    </main>
  );
}
