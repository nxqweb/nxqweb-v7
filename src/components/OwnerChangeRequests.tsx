import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Hammer } from "lucide-react";
import { useShortList } from "../lib/shortList";
import { supabase } from "../lib/supabaseClient";
import { ListFinder, ListMore } from "./ListFinder";
import { FACTS, factsToSend, noUpdateReason, waitingChangesFromRows, waitingWhy, type FactForm, type WaitingChange } from "../lib/changeRequests";
import { longDay } from "../lib/paymentDates";
import { plainError } from "../lib/plainError";

type Decision = "ask" | "apply" | "rebuild" | "done" | "decline";
const noItems: WaitingChange[] = [];
const itemText = (item: WaitingChange) => `${item.businessName} ${item.title}`;
type Open = { id: string; decision: Decision };
const actions: { decision: Decision; label: string; needsSite: boolean }[] = [
  { decision: "apply", label: "Change these facts", needsSite: true }, { decision: "rebuild", label: "Update their website", needsSite: true },
  { decision: "ask", label: "Ask the client", needsSite: false }, { decision: "done", label: "I did it myself", needsSite: false }, { decision: "decline", label: "Say no", needsSite: false },
];
const help: Record<Decision, string> = {
  apply: "Fill in only what changes. The website is updated with it, with the same checks as always.",
  rebuild: "Builds the website again with everything the client has saved: photos, logo, look and plan. Good for a redesign, new photos or a build that failed.",
  ask: "The client gets this question in their portal and by email. Their answer comes back here.",
  done: "The client is told that it is done. Add a few words if you like.",
  decline: "The client can read your reason in their portal.",
};
const send: Record<Decision, string> = { apply: "Update the website", rebuild: "Update the website", ask: "Send the question", done: "Mark as done", decline: "Send my answer" };
const told: Record<Decision, string> = {
  apply: "the update starts within a few minutes.", rebuild: "the update starts within a few minutes.", ask: "your question is sent.", done: "marked as done, and the client is told.", decline: "the client is told.",
};

// Owner card on /owner/exceptions: every website change that waits for a person. Until migration draft 70 is applied it shows `fallback`, the older card that knows redesigns only.
export function OwnerChangeRequests({ fallback }: { fallback: ReactNode }) {
  const [items, setItems] = useState<WaitingChange[] | null>(null);
  const list = useShortList(items ?? noItems, itemText);
  const [missing, setMissing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<Open | null>(null);
  const [text, setText] = useState("");
  const [facts, setFacts] = useState<FactForm>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    const result = supabase ? await supabase.rpc("owner_waiting_change_requests") : null;
    if (!result || result.error?.code === "PGRST202") { setMissing(true); return; }
    setFailed(Boolean(result.error));
    setItems(waitingChangesFromRows(result.data));
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (missing) return <>{fallback}</>;

  function toggle(id: string, decision: Decision) {
    if (busy) return;
    setOpen(open?.id === id && open.decision === decision ? null : { id, decision }); setText(""); setFacts({}); setError(""); setMessage("");
  }

  async function decide(item: WaitingChange) {
    if (!supabase || !open || busy) return;
    const { decision } = open;
    if ((decision === "ask" || decision === "decline") && text.trim().length < 5) { setError("Write a few words for the client first."); return; }
    const values = decision === "apply" ? factsToSend(facts) : null;
    if (values && Object.keys(values).length === 0) { setError("Fill in at least one thing to change."); return; }
    setBusy(true); setError("");
    const result = await supabase.rpc("owner_decide_change_request", { target_request_id: item.id, decision, words: text.trim() || null, facts: values });
    setBusy(false);
    if (result.error) { setError(plainError(result.error.message)); return; }
    setOpen(null); setMessage(`${item.businessName}: ${told[decision]}`);
    await load();
  }

  return (
    <section className="panel panel-wide" data-testid="owner-change-requests" style={{ marginTop: "1rem" }}>
      <div className="panel-title"><Hammer size={20} aria-hidden="true" /><div><h2>Website changes waiting for you</h2><p className="subtle">What clients asked for and the automatic part could not finish. Your answer goes to the client.</p></div></div>
      {message ? <p className="auth-success" role="status">{message}</p> : null}
      {failed ? <p className="auth-error" role="alert">The website changes could not be loaded. Nothing was changed. Refresh to try again.</p> : items === null ? <p className="subtle">Loading...</p> : items.length === 0 ? <p className="subtle">Nothing is waiting.</p> : (
        <><ListFinder label="Find a client or a change" list={list} />
        <div className="owner-message-list open-list">
          {list.shown.map((item) => {
            const active = open?.id === item.id ? open.decision : null;
            const blocked = noUpdateReason(item);
            return (
              <article className="owner-message-card" key={item.id}>
                <div className="owner-message-top"><strong>{item.businessName}: {item.title}</strong><span>{item.type}{item.createdAt ? ` · ${longDay(item.createdAt)}` : ""}</span></div>
                <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{item.description}</p>
                {item.answers.map((entry, index) => <p key={index}><strong>{entry.question || "Question"}</strong><br />{entry.answer}</p>)}
                {item.status === "needs_info" && item.question ? <p><strong>You are waiting for:</strong> {item.question}</p> : null}
                <p className="subtle">{waitingWhy(item)}{blocked ? ` ${blocked}` : ""}</p>
                <div className="client-control-row">
                  {actions.map((action) => <button aria-expanded={active === action.decision} className="icon-btn" disabled={busy || (action.needsSite && Boolean(blocked))} key={action.decision} onClick={() => toggle(item.id, action.decision)} type="button">{action.label}</button>)}
                </div>
                {active ? (
                  <form onSubmit={(event) => { event.preventDefault(); void decide(item); }}>
                    <p className="subtle">{help[active]}</p>
                    {active === "apply" ? (
                      <div className="setup-form-grid">
                        {FACTS.map((fact) => (
                          <label key={fact.key}><span>{fact.label}</span>
                            {fact.list || fact.key === "about" ? <textarea className="auth-input" disabled={busy} maxLength={2500} onChange={(event) => setFacts({ ...facts, [fact.key]: event.target.value })} rows={3} value={facts[fact.key] ?? ""} />
                              : <input className="auth-input" disabled={busy} maxLength={fact.key === "contact_phone" ? 32 : 180} onChange={(event) => setFacts({ ...facts, [fact.key]: event.target.value })} value={facts[fact.key] ?? ""} />}
                          </label>
                        ))}
                      </div>
                    ) : active === "rebuild" ? null : (
                      <label className="field">{active === "ask" ? "Your question" : active === "decline" ? "Why not, in words for the client" : "A few words for the client (optional)"}
                        <textarea className="auth-input" disabled={busy} maxLength={1000} onChange={(event) => setText(event.target.value)} rows={3} value={text} />
                      </label>
                    )}
                    {error ? <p className="auth-error" role="alert">{error}</p> : null}
                    <button className="wide-btn" disabled={busy} type="submit">{busy ? "Saving..." : send[active]}</button>
                  </form>
                ) : null}
              </article>
            );
          })}
        </div>
        <ListMore list={list} /></>
      )}
    </section>
  );
}
