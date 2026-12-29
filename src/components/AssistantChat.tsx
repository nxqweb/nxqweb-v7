import { useId, useLayoutEffect, useRef, useState } from "react";
import { Bot, Send, UserRound } from "lucide-react";
import { askHelpAi } from "../lib/portalHelpAi";
import { portalHelpAiOn } from "../lib/portalHelpConfig";
import { supabase } from "../lib/supabaseClient";
import { answerById, answerQuestion, maxTeamQuestionLength, personMessage, teamMessage, type AssistantChoice, type AssistantLink, type AssistantReply } from "../lib/assistantAnswers";

type Turn = { id: number; from: "you" | "assistant"; text: string; link?: AssistantLink; steps?: AssistantLink; offerTeam?: string; offerPerson?: string; told?: string | null; ai?: boolean; thinking?: boolean; choices?: AssistantChoice[] };

// Ask-the-assistant chat for the client portal. Instant answers come from a prepared list (see assistantAnswers.ts). Only when the client presses
// "Send to the Terium team" does anything leave the screen, and it goes through the normal portal message, so the team reply shows in Message history.
// `plain`: inside the Help window, which already has its own heading and frame. `page`: told to the team when a question is sent on.
export function AssistantChat({ canSend, suggestions, sendToTeam, plain = false, page, firstMode = "assistant", firstText = "" }: { canSend: boolean; suggestions: string[]; sendToTeam: (text: string) => Promise<boolean>; plain?: boolean; page?: string; firstMode?: "assistant" | "person"; firstText?: string }) {
  const boxId = useId();
  const [turns, setTurns] = useState<Turn[]>([{ id: 0, from: "assistant", text: "Hi! What do you want to know? If I cannot help, I can send it to the team." }]);
  const [draft, setDraft] = useState(firstText);
  const [sendingId, setSendingId] = useState<number | null>(null);
  const [sentIds, setSentIds] = useState<number[]>([]);
  // "assistant": questions get instant prepared answers. "person": what is typed goes straight to the team when the client presses Send.
  const [mode, setMode] = useState<"assistant" | "person">(firstMode);
  const [personBusy, setPersonBusy] = useState(false);
  const nextId = useRef(1);
  const logRef = useRef<HTMLDivElement | null>(null);

  // The newest message is always in view: all of it when it fits, otherwise from its first line.
  useLayoutEffect(() => {
    const log = logRef.current, newest = log?.lastElementChild;
    if (log && newest) log.scrollTop += newest.getBoundingClientRect().top - log.getBoundingClientRect().top;
  }, [turns]);
  const asTurn = (id: number, question: string, reply: AssistantReply): Turn => ({ id, from: "assistant", text: reply.text, link: reply.link, steps: reply.steps, offerTeam: reply.offerTeam ? question : undefined, offerPerson: !reply.offerTeam && reply.matched ? question : undefined, told: reply.matched, choices: reply.choices });

  function ask(question: string, known?: AssistantReply) {
    const clean = question.trim();
    if (!clean) return;
    const reply = known ?? answerQuestion(clean);
    const youId = nextId.current++;
    const botId = nextId.current++;
    // The prepared list comes first and is free. The AI helper is asked only when it is switched on and the list has no sure answer.
    const useAi = portalHelpAiOn && supabase && !known && !reply.sure && clean.length > 2;
    setTurns((current) => [...current, { id: youId, from: "you", text: clean }, useAi ? { id: botId, from: "assistant", text: "Let me look…", thinking: true } : asTurn(botId, clean, reply)]);
    setDraft("");
    if (!useAi) return;
    const earlier = turns.filter((turn) => turn.from === "you").map((turn) => turn.text);
    void askHelpAi(supabase!, clean, earlier).then((found) => {
      const next: Turn = found.kind === "answer"
        ? { id: botId, from: "assistant", text: found.text, ai: true, link: found.topic ? answerById(found.topic).link : undefined, steps: found.topic ? answerById(found.topic).steps : undefined, offerPerson: clean, told: found.topic }
        : found.kind === "person" ? { id: botId, from: "assistant", text: "This one is for a person. I can send it to the Terium team, and they reply in your messages on the start page.", offerTeam: clean } : asTurn(botId, clean, reply);
      setTurns((current) => current.map((turn) => (turn.id === botId ? next : turn)));
      });
  }

  async function send(turn: Turn) {
    const question = turn.offerTeam ?? turn.offerPerson;
    if (!question || sendingId !== null) return;
    setSendingId(turn.id);
    const ok = await sendToTeam(teamMessage(question, { page, told: turn.told }));
    setSendingId(null);
    const id = nextId.current++;
    if (ok) setSentIds((current) => [...current, turn.id]);
    setTurns((current) => [...current, { id, from: "assistant", text: ok ? "Done. I sent that to the Terium team. Their reply shows up in your messages on the start page." : "I could not send that just now. Nothing was sent. Please try again in a moment." }]);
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
    setTurns((current) => [...current, { id: youId, from: "you", text: clean }, { id: botId, from: "assistant", text: ok ? "Sent to the Terium team. A person reads it and replies in your messages on the start page." : "I could not send that just now. Nothing was sent. Please try again in a moment." }]);
    if (ok) setDraft("");
  }

  function submit() { if (mode === "person") void sendToPerson(draft); else ask(draft); }

  return (
    <section className={plain ? "assistant-chat assistant-chat-plain" : "panel panel-wide assistant-chat"} data-testid="assistant-chat" aria-label="Ask the Terium assistant">
      {plain ? null : <div className="panel-title"><Bot size={20} /><div><h2>Need help?</h2><p className="subtle">The assistant answers common questions right away. For anything else, message a person.</p></div></div>}
      <div className="client-control-row" role="group" aria-label="Who do you want to ask?" data-testid="assistant-mode">
        <button className={mode === "assistant" ? "icon-btn active" : "icon-btn"} type="button" aria-pressed={mode === "assistant"} onClick={() => setMode("assistant")}><Bot size={16} /> Ask the assistant</button>
        <button className={mode === "person" ? "icon-btn active" : "icon-btn"} type="button" aria-pressed={mode === "person"} onClick={() => setMode("person")}><UserRound size={16} /> Message a person</button>
      </div>
      <div className="assistant-log" ref={logRef} role="log" aria-live="polite" tabIndex={0} aria-label="Conversation">
        {turns.map((turn) => (
          <div key={turn.id} className={`assistant-turn assistant-${turn.from}`}>
            <span className="assistant-who">{turn.from === "you" ? <><UserRound size={14} /> You</> : <><Bot size={14} /> Assistant</>}</span>
            <p>{turn.text}</p>
            {turn.ai ? <small className="subtle">Written by AI. It can be wrong.</small> : null}
            {turn.link ? <a className="icon-btn" href={turn.link.href}>{turn.link.label}</a> : null}
            {turn.steps && page !== "/client/help" ? <a className="icon-btn" href={turn.steps.href}>{turn.steps.label}</a> : null}
            {turn.choices ? <div className="assistant-choices">{turn.choices.map((choice) => <button className="icon-btn" key={choice.id} onClick={() => ask(choice.title, answerById(choice.id))} type="button">{choice.title}</button>)}</div> : null}
            {turn.offerTeam ? <button className="wide-btn" type="button" disabled={!canSend || sendingId !== null || sentIds.includes(turn.id)} onClick={() => void send(turn)}>{sentIds.includes(turn.id) ? "Sent to the team" : sendingId === turn.id ? "Sending..." : "Send this to the Terium team"}</button> : null}
            {turn.offerPerson ? <button className="icon-btn" type="button" disabled={!canSend || sendingId !== null || sentIds.includes(turn.id)} onClick={() => void send(turn)}>{sentIds.includes(turn.id) ? "Sent to the team" : sendingId === turn.id ? "Sending..." : "Not what I needed: send my question to a person"}</button> : null}
          </div>
        ))}
      </div>
      {mode === "assistant" ? (plain && turns.length > 1 ? null : <div className="assistant-suggestions" role="group" aria-label="Suggested questions">
        {suggestions.map((question) => <button key={question} className="icon-btn" type="button" onClick={() => ask(question)}>{question}</button>)}
      </div>) : <p className="subtle" data-testid="person-mode-note">This goes to a real person on the Terium team, not the assistant. Their reply shows up in your messages on the start page.</p>}
      <form className="assistant-form" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        <label className="auth-label" htmlFor={boxId}><span>{mode === "person" ? "Your message to the Terium team" : "Your question"}</span></label>
        <textarea id={boxId} className="auth-input" rows={mode === "person" ? 4 : 2} maxLength={mode === "person" ? maxTeamQuestionLength : 500} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={mode === "person" ? "Example: I paid by bank transfer this morning. Can you switch my plan on?" : "Example: What is SEO?"} onKeyDown={(event) => { if (mode === "assistant" && event.key === "Enter" && !event.shiftKey) { event.preventDefault(); ask(draft); } }} />
        <button className="wide-btn" type="submit" disabled={!draft.trim() || (mode === "person" && (personBusy || !canSend))}><Send size={16} /> {mode === "person" ? (personBusy ? "Sending..." : "Send to the team") : "Ask"}</button>
      </form>
    </section>
  );
}
