import { Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AI_RULES_LENGTH, aiCountLines, friendlyAiError, type AssistantAiGateway, type AssistantAiState } from "../lib/siteAssistantAi";

// "Let AI answer the rest": the client's own switch for AI answers on their website, with what it must stay away from and what it did this month.
export function AssistantAiPanel({ gateway, assistantOn }: { gateway: AssistantAiGateway; assistantOn: boolean }) {
  const [state, setState] = useState<AssistantAiState | null>(null);
  const [failed, setFailed] = useState(false);
  const [rules, setRules] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [round, setRound] = useState(0);
  const typed = useRef(false);

  useEffect(() => {
    let current = true;
    gateway.load().then((next) => { if (!current) return; setState(next); if (!typed.current) setRules(next.rules); setFailed(false); }, () => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [gateway, round]);

  // The switch keeps the saved words: text that is typed but not saved is never saved by accident.
  async function save(enabled: boolean, words: string, done: string) {
    if (busy) return;
    setBusy(true); setNotice(""); setError("");
    try {
      const next = await gateway.save({ enabled, rules: words.trim() });
      setState(next);
      if (words !== state?.rules || !typed.current) { typed.current = false; setRules(next.rules); }
      setNotice(done);
    } catch (failure) { setError(friendlyAiError(failure)); }
    setBusy(false);
  }

  return (
    <section className="panel panel-wide" aria-labelledby="assistant-ai-title" data-testid="assistant-ai">
      <div className="panel-title"><Sparkles size={20} /><h2 id="assistant-ai-title">Let AI answer the rest</h2></div>
      <p>When none of your answers fits, an AI can write a short one. It only knows what is already public: your answers here, your website, your store and your booking page. If the answer is not in there, it says it is not sure and shows your contact form.</p>
      {failed && !state ? <div className="auth-error" role="alert">This part could not be loaded right now. <button className="icon-btn" onClick={() => setRound(round + 1)} type="button">Try again</button></div> : null}
      {!failed && !state ? <div className="empty-state" role="status">Loading...</div> : null}
      <div aria-live="polite">{notice ? <div className="auth-success" role="status" data-testid="assistant-ai-notice">{notice}</div> : null}</div>
      {error ? <div className="auth-error" role="alert" data-testid="assistant-ai-error">{error}</div> : null}
      {state ? (
        <>
          <label className="settings-card assistant-switch">
            <span>Turn AI answers on</span>
            <input checked={state.enabled} disabled={busy} onChange={(event) => void save(event.target.checked, state.rules, event.target.checked ? "Saved. AI answers are on." : "Saved. AI answers are off.")} type="checkbox" />
          </label>
          <p className="subtle">{state.enabled && !assistantOn ? "Your assistant itself is still off. Turn it on above, or visitors see nothing." : "Your own answers always come first and cost nothing. AI answers use your plan's monthly AI allowance. When it is used up, your own answers keep working."}</p>
          <label className="auth-label" htmlFor="assistant-ai-rules">What it should not talk about <small>(optional, up to {AI_RULES_LENGTH} characters)</small></label>
          <textarea className="auth-input" id="assistant-ai-rules" maxLength={AI_RULES_LENGTH} onChange={(event) => { typed.current = true; setRules(event.target.value); }} placeholder="For example: do not compare us with other shops, and never talk about how long a job takes." rows={3} value={rules} />
          <p className="subtle">Do not write secrets here. The AI is told to keep this to itself, but it reads it.</p>
          <button className="wide-btn" disabled={busy} onClick={() => void save(state.enabled, rules, "Saved. The AI keeps to this from now on.")} type="button">Save this</button>
          <h3>This month</h3>
          <ul data-testid="assistant-ai-counts">{aiCountLines(state.counts).map((line) => <li key={line}>{line}</li>)}</ul>
          <p className="subtle">Visitors see that they are talking to an AI, and each AI answer is marked. AI can still get things wrong, so try the chat on your own site now and then.</p>
        </>
      ) : null}
    </section>
  );
}
