import { MailCheck } from "lucide-react";
import { ResendConfirmation } from "../components/ResendConfirmation";
import { signupEmail } from "../lib/signupEmail";

export function CheckEmail() {
  return (
    <main className="nxq-page">
      <section className="portal-shell portal-auth-shell">
        <a className="badge" href="/">
          Terium Web
        </a>

        <div className="auth-card">
          <div className="panel-title">
            <MailCheck size={22} />
            <h1>Check your email</h1>
          </div>

          <p className="hero-copy">
            We sent a verification link to your email. After verification, you
            will be able to access your Terium Web client portal.
          </p>
          <p className="subtle" data-testid="already-have-account">
            Already had an account with this email? Then no email comes. <a href="/portal/login">Log in</a> or <a href="/portal/forgot-password">reset your password</a> instead.
          </p>
          <ResendConfirmation startEmail={signupEmail()} />

          <div className="auth-actions">
            <a className="primary-btn" href="/portal/login">
              Back to login
            </a>

            <a className="secondary-btn" href="/">
              Return home
            </a>
          </div>
        </div>
      </section>
    </main>
  );
}

