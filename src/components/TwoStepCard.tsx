import { useCallback, useEffect, useState } from "react";
import { ShieldCheck, Trash2 } from "lucide-react";
import { cleanCode, finishStep, mySteps, removeStep, startStep, type Step } from "../lib/twoStep";

const day = (when: string) => new Date(when).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });

// Set up, add and remove the second login step. Used on the client's settings page and the owner's security page.
export function TwoStepCard({ why }: { why: string }) {
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [setup, setSetup] = useState<{ id: string; picture: string; key: string } | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [note, setNote] = useState("");
  const [asking, setAsking] = useState("");

  const load = useCallback(async () => {
    const found = await mySteps();
    setSteps(found);
    if (!found) setProblem("Two-step login could not be loaded right now.");
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function begin() {
    setBusy(true); setProblem(""); setNote("");
    const made = await startStep(`Authenticator app ${(steps?.length ?? 0) + 1}, ${new Date().toISOString().slice(0, 16).replace("T", " ")}`);
    setBusy(false);
    if ("problem" in made) setProblem(made.problem); else { setSetup(made); setCode(""); }
  }
  async function finish() {
    if (!setup) return;
    if (code.length !== 6) { setProblem("Enter the six numbers from your app."); return; }
    setBusy(true); setProblem("");
    const found = await finishStep(setup.id, code);
    setBusy(false);
    if (found) { setProblem(found); setCode(""); return; }
    setSetup(null); setNote("Done. From now on, logging in needs your password and a code from your app."); await load();
  }
  async function remove(id: string) {
    setBusy(true); setProblem(""); setNote("");
    const gone = await removeStep(id);
    setBusy(false); setAsking("");
    if (!gone) { setProblem("That could not be removed right now. Log in again and retry."); return; }
    setNote("Removed."); await load();
  }

  return (
    <section className="panel panel-wide" data-testid="two-step-card" id="two-step">
      <div className="panel-title"><ShieldCheck size={20} /><div><h2>Two-step login</h2><p className="subtle">{why}</p></div></div>
      {problem ? <div className="auth-error" role="alert">{problem}</div> : null}
      {note ? <div className="auth-success" role="status">{note}</div> : null}
      {steps?.map((step) => (
        <div className="owner-message-card" key={step.id}>
          <strong>Authenticator app</strong><span className="subtle">On since {day(step.since)}</span>
          {asking === step.id
            ? <div className="client-control-row"><span>{steps.length === 1 ? "Then your password alone opens your account again." : "Your other app keeps working."}</span><button className="icon-btn" disabled={busy} onClick={() => void remove(step.id)} type="button">Yes, remove it</button><button className="icon-btn" onClick={() => setAsking("")} type="button">Keep it</button></div>
            : <button className="icon-btn" onClick={() => setAsking(step.id)} type="button"><Trash2 size={16} /> Remove</button>}
        </div>
      ))}
      {steps?.length === 1 && !setup ? <p className="subtle">Tip: add the same step on a second device or in your password manager, so a lost phone does not lock you out.</p> : null}
      {setup ? (
        <div data-testid="two-step-setup">
          <ol>
            <li>Open an authenticator app, for example Google Authenticator, 1Password or the Passwords app on a Mac.</li>
            <li>Scan this picture, or type the key by hand.</li>
            <li>Enter the six numbers the app shows.</li>
          </ol>
          <img alt="Picture to scan with your authenticator app" height={180} src={setup.picture} style={{ background: "#fff", borderRadius: 12, padding: 8 }} width={180} />
          <p className="subtle">Key: <code style={{ overflowWrap: "anywhere" }}>{setup.key}</code></p>
          <label className="auth-label" htmlFor="two-step-setup-code">Code from the app</label>
          <input autoComplete="one-time-code" className="auth-input" id="two-step-setup-code" inputMode="numeric" onChange={(event) => setCode(cleanCode(event.target.value))} placeholder="123456" value={code} />
          <div className="client-control-row"><button className="wide-btn" disabled={busy} onClick={() => void finish()} type="button">{busy ? "Checking..." : "Turn it on"}</button><button className="icon-btn" onClick={() => setSetup(null)} type="button">Cancel</button></div>
        </div>
      ) : steps ? <button className="icon-btn" disabled={busy} onClick={() => void begin()} type="button"><ShieldCheck size={16} /> {steps.length ? "Add another device" : "Set up two-step login"}</button> : null}
    </section>
  );
}
