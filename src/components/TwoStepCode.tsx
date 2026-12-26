import { useState, type FormEvent } from "react";
import { ShieldCheck } from "lucide-react";
import { supabase } from "../lib/supabaseClient";
import { cleanCode, enterCode } from "../lib/twoStep";

// The second question after the password: the six numbers from the person's authenticator app.
export function TwoStepCode({ onDone }: { onDone: () => void }) {
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  async function send(event: FormEvent) {
    event.preventDefault();
    if (code.length !== 6) { setProblem("Enter the six numbers from your authenticator app."); return; }
    setBusy(true); setProblem("");
    const found = await enterCode(code);
    setBusy(false);
    if (found) { setProblem(found); setCode(""); return; }
    onDone();
  }

  async function leave() {
    await supabase?.auth.signOut({ scope: "local" });
    window.location.replace("/portal/login");
  }

  return (
    <main className="nxq-page">
      <section className="portal-shell portal-auth-shell">
        <form className="auth-card" data-testid="two-step-code" onSubmit={(event) => void send(event)}>
          <div className="panel-title"><ShieldCheck size={22} /><h1>One more step</h1></div>
          <p className="subtle">Open your authenticator app and type the six numbers it shows for Terium.</p>
          {problem ? <div className="auth-error" role="alert">{problem}</div> : null}
          <label className="auth-label" htmlFor="two-step-code">Code</label>
          <input autoComplete="one-time-code" autoFocus className="auth-input" id="two-step-code" inputMode="numeric" onChange={(event) => setCode(cleanCode(event.target.value))} placeholder="123456" value={code} />
          <button className="primary-btn auth-submit" disabled={busy} type="submit">{busy ? "Checking..." : "Continue"}</button>
          <p className="auth-note">Lost your phone? <a href="/contact">Contact us</a>. <button className="icon-btn" onClick={() => void leave()} type="button">Log out</button></p>
        </form>
      </section>
    </main>
  );
}
