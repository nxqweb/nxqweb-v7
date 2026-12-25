import { useEffect, useState, type FormEvent } from "react";
import { Trash2 } from "lucide-react";
import { askForDeletion, needsCode } from "../lib/dataDeletion";
import { longDay, runningDeletion, type DeletionRequest } from "../lib/deletionWords";
import { cleanCode } from "../lib/twoStep";
import { supabase } from "../lib/supabaseClient";

// The client's own "delete my account and data": says what goes and what stays, asks for the password (or code), and can be stopped until the day.
export function DeleteMyData({ requests, onChange }: { requests: DeletionRequest[]; onChange: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [withCode, setWithCode] = useState(false);
  const [proof, setProof] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [note, setNote] = useState("");
  const running = runningDeletion(requests);
  useEffect(() => { if (open) void needsCode().then(setWithCode); }, [open]);

  async function send(event: FormEvent) {
    event.preventDefault();
    if (!proof) { setProblem(withCode ? "Enter the six numbers from your authenticator app." : "Enter your password."); return; }
    setBusy(true); setProblem(""); setNote("");
    const answer = await askForDeletion(proof, withCode);
    setBusy(false); setProof("");
    if ("problem" in answer) { setProblem(answer.problem); return; }
    setOpen(false);
    if (!answer.eraseAfter) setNote("We have your request. The Terium team will contact you about it.");
    await onChange();
  }
  async function keep() {
    setBusy(true); setProblem(""); setNote("");
    const kept = await supabase?.rpc("cancel_current_account_deletion");
    setBusy(false);
    if (!kept || kept.error || !kept.data) { setProblem("That could not be stopped right now. Please try again or message your Terium team."); return; }
    setNote("Good to have you back. Nothing will be deleted."); await onChange();
  }

  return (
    <section className="panel panel-wide" data-testid="delete-my-data">
      <div className="panel-title"><Trash2 size={20} /><div><h2>Delete my account and data</h2><p className="subtle">You get 30 days to download your data or change your mind.</p></div></div>
      {problem ? <div className="auth-error" role="alert">{problem}</div> : null}
      {note ? <div className="auth-success" role="status">{note}</div> : null}
      {running ? (
        <div className="owner-message-card">
          <strong>{running.status === "processing" ? "Your data is being deleted now." : `Your account will be deleted after ${running.due_at ? longDay(running.due_at) : "30 days"}.`}</strong>
          {running.status === "queued" ? <>
            <span className="subtle">Do you still pay for a plan? Ask us to cancel it first. We never delete an account that is still being paid for.</span>
            <button className="wide-btn" disabled={busy} onClick={() => void keep()} type="button">Keep my account</button>
          </> : null}
        </div>
      ) : open ? (
        <form onSubmit={(event) => void send(event)}>
          <ul>
            <li>Goes: your website, pictures, files, messages, your customers' details and your login.</li>
            <li>Stays: what you paid and when, because tax law asks for it. Without your contact details.</li>
            <li>Locked backups still hold your data for up to 90 days, then they are gone too.</li>
          </ul>
          <label className="auth-label" htmlFor="delete-proof">{withCode ? "Code from your authenticator app" : "Your password"}</label>
          {withCode
            ? <input autoComplete="one-time-code" className="auth-input" id="delete-proof" inputMode="numeric" onChange={(event) => setProof(cleanCode(event.target.value))} placeholder="123456" value={proof} />
            : <input autoComplete="current-password" className="auth-input" id="delete-proof" onChange={(event) => setProof(event.target.value)} type="password" value={proof} />}
          <div className="client-control-row"><button className="wide-btn" disabled={busy} type="submit">{busy ? "Checking..." : "Delete everything in 30 days"}</button><button className="icon-btn" onClick={() => { setOpen(false); setProof(""); setProblem(""); }} type="button">Cancel</button></div>
        </form>
      ) : <button className="wide-btn" onClick={() => { setOpen(true); setNote(""); }} type="button"><Trash2 size={16} /> Delete my account and data</button>}
    </section>
  );
}
