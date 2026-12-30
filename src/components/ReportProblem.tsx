import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BookOpen, CircleHelp, Flag, Send, X } from "lucide-react";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";
import { questionsForPage } from "../lib/assistantAnswers";
import { onHelpWish, type HelpWish } from "../lib/helpWindow";
import { buildProblemReport, problemCategories, problemLimits } from "../lib/problemReport";

const AssistantChat = lazy(() => import("./AssistantChat").then((part) => ({ default: part.AssistantChat })));

// "Help" on every client page: the assistant answers right away with questions that fit the page, one press writes to a person, and "Report a problem" opens a short form.
// Whatever is sent reaches the Terium team as a labelled portal message; nothing is sent before the client presses a send button.
export function ReportProblem() {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const openerRef = useRef<HTMLButtonElement | null>(null);
  const cameFrom = useRef<HTMLElement | null>(null); // the button on the page that opened this window, if it was not the one in the bar
  const [bar, setBar] = useState<HTMLElement | null>(null); // the top bar holds the button, so it never covers the page
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState("broken");
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<"help" | "report">("help");
  const [wish, setWish] = useState<HelpWish>({}); // what another page asked for when it opened this window
  const path = window.location.pathname;

  useEffect(() => { setBar(document.getElementById("portal-bar-actions")); }, []);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
  }, [open]);

  useEffect(() => onHelpWish((next) => { cameFrom.current = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null; setSent(false); setError(""); setView("help"); setWish(next); setOpen(true); }), []);

  function giveBackFocus() { (cameFrom.current?.isConnected ? cameFrom.current : openerRef.current)?.focus(); }
  function close() {
    dialogRef.current?.close();
    setOpen(false);
    giveBackFocus();
  }

  function begin() { cameFrom.current = null; setWish({}); setSent(false); setError(""); setView("help"); setOpen(true); }
  async function sendToTeam(message: string) {
    if (!isSupabaseConfigured || !supabase) return false;
    try { return !(await supabase.rpc("send_client_portal_message", { message_text: message })).error; } catch { return false; }
  }

  async function submit() {
    if (busy) return;
    const built = buildProblemReport({ category, text, path, width: window.innerWidth, height: window.innerHeight });
    if (!built.ok) { setError(built.error); return; }
    if (!isSupabaseConfigured || !supabase) { setError("Reporting is unavailable right now. Please try again later."); return; }
    setBusy(true); setError("");
    try {
      const result = await supabase.rpc("send_client_portal_message", { message_text: built.message });
      if (result.error) setError("We could not send your report. Nothing was sent. Please try again in a moment.");
      else { setSent(true); setText(""); }
    } catch { setError("We could not send your report. Nothing was sent. Please try again in a moment."); }
    setBusy(false);
  }

  return (
    <>
      {bar ? createPortal(<button ref={openerRef} className="report-problem-btn icon-btn" type="button" aria-label="Help, or report a problem" onClick={begin} data-testid="report-problem-open"><CircleHelp size={17} aria-hidden="true" /> <span className="report-problem-label">Help</span></button>, bar) : null}
      {open ? <dialog ref={dialogRef} className="report-problem-dialog" aria-labelledby={view === "help" ? "portal-help-title" : "report-problem-title"} onClose={() => { setOpen(false); giveBackFocus(); }}>
        {view === "help" ? <div className="portal-help" data-testid="portal-help">
          <div className="portal-help-head"><h2 id="portal-help-title">Help</h2><button aria-label="Close help" className="icon-btn" onClick={close} type="button"><X size={18} aria-hidden="true" /></button></div>
          <Suspense fallback={<p className="subtle" role="status">Loading…</p>}><AssistantChat canSend firstMode={wish.person ? "person" : "assistant"} firstText={wish.text} page={path} plain sendToTeam={sendToTeam} suggestions={questionsForPage(path)} /></Suspense>
          {path === "/client/help" ? null : <a className="icon-btn" href="/client/help"><BookOpen size={16} aria-hidden="true" /> All answers, step by step</a>}
          <button className="icon-btn" data-testid="report-problem-form" onClick={() => setView("report")} type="button"><Flag size={16} aria-hidden="true" /> Something is broken? Report a problem</button>
        </div> : <form method="dialog" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          <h2 id="report-problem-title">Report a problem</h2>
          {sent ? <>
            <p className="auth-success" role="status">Thank you! The Terium team got your report and will reply in your messages.</p>
            <button className="wide-btn" type="button" onClick={close}>Close</button>
          </> : <>
            <p className="subtle">Tell us what happened. The team sees which page you were on. Please do not type passwords or card numbers.</p>
            <label className="auth-label" htmlFor="report-category"><span>What kind of report?</span></label>
            <select id="report-category" className="auth-input" value={category} onChange={(event) => setCategory(event.target.value)}>
              {problemCategories.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
            <label className="auth-label" htmlFor="report-text"><span>What happened? <em className="required-mark">(required)</em></span></label>
            <textarea id="report-text" className="auth-input" rows={5} maxLength={problemLimits.max} value={text} onChange={(event) => setText(event.target.value)} aria-invalid={error ? true : undefined} aria-describedby={error ? "report-error" : undefined} placeholder="Example: I pressed Save on the Products page and nothing happened." />
            {error ? <div className="auth-error" id="report-error" role="alert">{error}</div> : null}
            <div className="settings-grid">
              <button className="wide-btn" type="submit" disabled={busy}><Send size={16} /> {busy ? "Sending..." : "Send report"}</button>
              <button className="icon-btn" type="button" onClick={close}>Cancel</button>
            </div>
          </>}
        </form>}
      </dialog> : null}
    </>
  );
}
