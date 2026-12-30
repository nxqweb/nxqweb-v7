import { useState } from "react";

// The question about one website change and the box to answer it. `onAnswer` returns an error to show, or an empty string when it was sent.
export function ChangeQuestion({ id, question, onAnswer }: { id: string; question: string; onAnswer: (answer: string) => Promise<string> }) {
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    if (busy || answer.trim().length < 2) return;
    setBusy(true); setError("");
    setError(await onAnswer(answer.trim()));
    setBusy(false);
  }
  return (
    <form className="notice-card warning" data-testid="change-question" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <label className="auth-label" htmlFor={`answer-${id}`}>{question || "Can you tell us a little more about this change?"}</label>
      <textarea className="auth-input" disabled={busy} id={`answer-${id}`} maxLength={2000} onChange={(event) => setAnswer(event.target.value)} rows={3} value={answer} />
      {error ? <p className="auth-error" role="alert">{error}</p> : null}
      <button className="wide-btn" disabled={busy || answer.trim().length < 2} type="submit">{busy ? "Sending..." : "Send my answer"}</button>
    </form>
  );
}
