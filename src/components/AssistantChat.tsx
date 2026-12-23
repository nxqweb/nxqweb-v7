import { useRef, useState } from "react";
import { Bot, Send, UserRound } from "lucide-react";
import { answerQuestion, maxTeamQuestionLength, personMessage, suggestedQuestions, teamMessage, type AssistantLink } from "../lib/assistantAnswers";

type Turn = { id: number; from: "you" | "assistant"; text: string; link?: AssistantLink; offerTeam?: string; offerPerson?: string };

// Ask-the-assistant chat for the client portal. Instant answers come from a prepared list (see assistantAnswers.ts). Only when the client presses
// "Send to the Terium team" does anything leave the screen, and it goes through the normal portal message, so the team reply shows in Message history.
export function AssistantChat({ canSend, sendToTeam }: { canSend: boolean; sendToTeam: (text: string) => Promise<boolean> }) {
  const [turns, setTurns] = useState<Turn[]>([{ id: 0, from: "assistant", text: "Hi! Ask me about your website or store. I answer common questions instantly. If I cannot help, I can send it to the Terium team." }]);
  const [draft, setDraft] = useState("");
  const [sendingId, setSendingId] = useState<number | null>(null);
  const [sentIds, setSentIds] = useState<number[]>([]);
  // "assistant": questions get instant prepared answers. "person": what is typed goes straight to the team when the client presses Send.
  const [mode, setMode] = useState<"assistant" | "person">("assistant");
  const [personBusy, setPersonBusy] = useState(false);
  const nextId = useRef(1);
  const logRef = useRef<HTMLDivElement | null>(null);

  function ask(question: string) {
    const clean = question.trim();
    if (!clean) return;
    const reply = answerQuestion(clean);
    const youId = nextId.current++;
    const botId = nextId.current++;
    setTurns((current) => [...current, { id: youId, from: "you", text: clean }, { id: botId, from: "assistant", text: reply.text, link: reply.link, offerTeam: reply.offerTeam ? clean : undefined, offerPerson: !reply.offerTeam && reply.matched ? clean : undefined }]);
    setDraft("");
    window.setTimeout(() => { const el = logRef.current; if (el) el.scrollTop = el.scrollHeight; }, 0);
  }

  async function send(turn: Turn) {
    const question = turn.offerTeam ?? turn.offerPerson;
    if (!question || sendingId !== null) return;
    setSendingId(turn.id);
    const ok = await sendToTeam(teamMessage(question));
    setSendingId(null);
    const id = nextId.current++;
    if (ok) setSentIds((current) => [...current, turn.id]);
    setTurns((current) => [...current, { id, from: "assistant", text: ok ? "Done. I sent that to the Terium team. Their reply will show up in your message history below." : "I could not send that just now. Nothing was sent. Please try again in a moment." }]);
  }

  // Person mode: the typed text goes to the team only when the client presses "Send to the team" (the form submit).
  async function sendToPerson(text: string) {
    const clean = text.trim();
    if (!clean || personBusy || !canSend) return;
    setPersonBusy(true);
    const ok = await sendToTeam(personMessage(clean));
    setPersonBusy(false);
    const youId = nextId.current++;
    const botId = nextId.current++;
    setTurns((current) => [...current, { id: youId, from: "you", text: clean }, { id: botId, from: "assistant", text: ok ? "Sent to the Terium team. A person will reply in your message history below, usually within one business day." : "I could not send that just now. Nothing was sent. Please try again in a moment." }]);
    if (ok) setDraft("");
    window.setTimeout(() => { const el = logRef.current; if (el) el.scrollTop = el.scrollHeight; }, 0);
  }

  function submit() { if (mode === "person") void sendToPerson(draft); else ask(draft); }

  return (
    <section className="panel panel-wide assistant-chat" data-testid="assistant-chat" aria-label="Ask the Terium assistant">
      <div className="panel-title"><Bot size={20} /><div><h2>Ask the Terium assistant</h2><p className="subtle">Instant answers to common questions. Not a person: for anything it cannot answer, one button sends it to the team. Want a person right away? Choose "Message a person".</p></div></div>
      <div className="client-control-row" role="group" aria-label="Who do you want to ask?" data-testid="assistant-mode">
        <button className={mode === "assistant" ? "icon-btn active" : "icon-btn"} type="button" aria-pressed={mode === "assistant"} onClick={() => setMode("assistant")}><Bot size={16} /> Ask the assistant</button>
        <button className={mode === "person" ? "icon-btn active" : "icon-btn"} type="button" aria-pressed={mode === "person"} onClick={() => setMode("person")}><UserRound size={16} /> Message a person</button>
      </div>
      <div className="assistant-log" ref={logRef} role="log" aria-live="polite" tabIndex={0} aria-label="Conversation">
        {turns.map((turn) => (
          <div key={turn.id} className={`assistant-turn assistant-${turn.from}`}>
            <span className="assistant-who">{turn.from === "you" ? <><UserRound size={14} /> You</> : <><Bot size={14} /> Assistant</>}</span>
            <p>{turn.text}</p>
            {turn.link ? <a className="icon-btn" href={turn.link.href}>{turn.link.label}</a> : null}
            {turn.offerTeam ? <button className="wide-btn" type="button" disabled={!canSend || sendingId !== null || sentIds.includes(turn.id)} onClick={() => void send(turn)}>{sentIds.includes(turn.id) ? "Sent to the team" : sendingId === turn.id ? "Sending..." : "Send this to the Terium team"}</button> : null}
            {turn.offerPerson ? <button className="icon-btn" type="button" disabled={!canSend || sendingId !== null || sentIds.includes(turn.id)} onClick={() => void send(turn)}>{sentIds.includes(turn.id) ? "Sent to the team" : sendingId === turn.id ? "Sending..." : "Not what I needed: send my question to a person"}</button> : null}
          </div>
        ))}
      </div>
      {mode === "assistant" ? <div className="assistant-suggestions" role="group" aria-label="Suggested questions">
        {suggestedQuestions.map((question) => <button key={question} className="icon-btn" type="button" onClick={() => ask(question)}>{question}</button>)}
      </div> : <p className="subtle" data-testid="person-mode-note">This goes to a real person on the Terium team, not the assistant. Their reply shows up in your message history below.</p>}
      <form className="assistant-form" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        <label className="auth-label" htmlFor="assistant-question"><span>{mode === "person" ? "Your message to the Terium team" : "Your question"}</span></label>
        <textarea id="assistant-question" className="auth-input" rows={mode === "person" ? 4 : 2} maxLength={mode === "person" ? maxTeamQuestionLength : 500} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={mode === "person" ? "Example: I paid by bank transfer this morning. Can you switch my plan on?" : "Example: What is SEO?"} onKeyDown={(event) => { if (mode === "assistant" && event.key === "Enter" && !event.shiftKey) { event.preventDefault(); ask(draft); } }} />
        <button className="wide-btn" type="submit" disabled={!draft.trim() || (mode === "person" && (personBusy || !canSend))}><Send size={16} /> {mode === "person" ? (personBusy ? "Sending..." : "Send to the team") : "Ask"}</button>
      </form>
    </section>
  );
}
