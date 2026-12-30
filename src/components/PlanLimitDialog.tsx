import { useEffect, useRef, useState } from "react";
import { limitWords, MAX_LIMIT_NOTE, NO_LIMIT_FACTS, type LimitFacts, type LimitKind } from "../lib/planLimit";

// The window a client sees when something is past what their plan covers. It never charges anything: it explains, and sends the team a request.
type Props = { kind: LimitKind; facts: () => Promise<LimitFacts>; note?: string; onAsk: (note: string) => Promise<boolean>; onClose: () => void };

export function PlanLimitDialog({ kind, facts, note: firstNote = "", onAsk, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [known, setKnown] = useState(NO_LIMIT_FACTS);
  const [note, setNote] = useState(firstNote);
  const [state, setState] = useState<"open" | "sending" | "sent" | "failed">("open");
  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => { let here = true; void facts().then((next) => { if (here) setKnown(next); }); return () => { here = false; }; }, [facts]);
  const words = limitWords(kind, known);

  async function ask() {
    if (state === "sending") return;
    setState("sending");
    setState((await onAsk(note).catch(() => false)) ? "sent" : "failed");
  }

  return (
    <dialog aria-labelledby="plan-limit-title" className="report-problem-dialog plan-limit" data-testid="plan-limit" onClose={onClose} ref={dialog}>
      <form method="dialog" onSubmit={(event) => { event.preventDefault(); void ask(); }}>
        <h2 id="plan-limit-title">{state === "sent" ? "We got your request" : words.title}</h2>
        {state === "sent" ? <>
          <p role="status">Your team answers in your messages, with the price first. Nothing has been charged.</p>
          <button className="wide-btn" onClick={() => dialog.current?.close()} type="button">Close</button>
        </> : <>
          {words.lines.map((line) => <p key={line}>{line}</p>)}
          <label className="auth-label" htmlFor="plan-limit-note"><span>What would you like? (optional)</span></label>
          <textarea className="auth-input" id="plan-limit-note" maxLength={MAX_LIMIT_NOTE} onChange={(event) => setNote(event.target.value)} rows={3} value={note} />
          {state === "failed" ? <div className="auth-error" role="alert">We could not send your request. Nothing was sent. Please try again in a moment.</div> : null}
          <div className="settings-grid">
            <button className="wide-btn" disabled={state === "sending"} type="submit">{state === "sending" ? "Sending..." : words.ask}</button>
            <button className="icon-btn" onClick={() => dialog.current?.close()} type="button">{words.later}</button>
          </div>
        </>}
      </form>
    </dialog>
  );
}
