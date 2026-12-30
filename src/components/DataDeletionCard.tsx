import { useCallback, useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { deletionLine, stepsByHand, type OwnerDeletions } from "../lib/deletionWords";
import { supabase } from "../lib/supabaseClient";

const WAITS: [string, string][] = [["", "Never by itself"], ["30", "After 30 days"], ["90", "After 90 days"], ["180", "After 6 months"], ["365", "After 1 year"]];

// The owner's side of "delete my data": the switch, who is planned, and what is left to remove by hand in other services. Hidden until the database update is in.
export function DataDeletionCard() {
  const [state, setState] = useState<OwnerDeletions | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  const load = useCallback(async () => {
    const found = await supabase?.rpc("owner_data_deletions");
    const data = found && !found.error ? (found.data as OwnerDeletions | null) : null;
    if (Array.isArray(data?.requests)) setState(data);
  }, []);
  useEffect(() => { void load(); }, [load]);
  if (!state) return null;

  async function run(name: string, values: Record<string, unknown>) {
    setBusy(true); setProblem("");
    const answer = await supabase?.rpc(name, values);
    setBusy(false); setAsking(false);
    if (!answer || answer.error) setProblem("That did not work. Reload the page and try again.");
    await load();
  }
  const save = (enabled: boolean, days: number | null) => run("owner_set_data_deletion", { target_enabled: enabled, target_left_after_days: days });

  return (
    <section className="panel panel-wide" data-testid="data-deletion">
      <div className="panel-title"><Trash2 size={20} /><div><h2>Deleting client data</h2><p className="subtle">A client who asks gets 30 days to change their mind. Then their files, details and login are deleted for good. What they paid stays for taxes.</p></div></div>
      {problem ? <div className="auth-error" role="alert">{problem}</div> : null}
      <div className={state.enabled ? "auth-success" : "empty-state"} role="status">{state.enabled ? "Switched on. Due accounts are deleted at night." : "Switched off. Clients can ask, but nothing is deleted."}</div>
      {asking
        ? <div className="client-control-row"><span>From then on, accounts that are due are really deleted. That cannot be undone.</span><button className="icon-btn" disabled={busy} onClick={() => void save(true, state.left_after_days)} type="button">Yes, switch it on</button><button className="icon-btn" onClick={() => setAsking(false)} type="button">Not now</button></div>
        : <button className="wide-btn" disabled={busy} onClick={() => state.enabled ? void save(false, state.left_after_days) : setAsking(true)} type="button">{state.enabled ? "Switch it off" : "Switch it on"}</button>}
      <label className="auth-label" htmlFor="left-after">Delete clients who cancelled</label>
      <select className="auth-input" disabled={busy} id="left-after" onChange={(event) => void save(state.enabled, event.target.value ? Number(event.target.value) : null)} value={state.left_after_days ?? ""}>
        {WAITS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        {state.left_after_days && !WAITS.some(([value]) => value === String(state.left_after_days)) ? <option value={state.left_after_days}>After {state.left_after_days} days</option> : null}
      </select>
      <p className="subtle">They get an email 30 days before, and can keep their account.</p>
      {state.requests.map((item) => (
        <div className="owner-message-card" key={item.id}>
          <strong>{item.business_name || item.code}</strong>
          <span className="subtle">{item.reason === "left" ? "Cancelled a while ago. " : ""}{deletionLine(item, state.enabled, new Date())}</span>
          {item.status === "completed" ? <>
            <ul>{stepsByHand(item).map((step) => <li key={step} style={{ overflowWrap: "anywhere" }}>{step}</li>)}{stepsByHand(item).length ? null : <li>Nothing. They had no website or Stripe customer.</li>}</ul>
            <button className="icon-btn" disabled={busy} onClick={() => void run("owner_decide_data_deletion", { target_request_id: item.id, target_decision: "steps_done" })} type="button">Done, forget this list</button>
          </> : item.status !== "processing" ? <button className="icon-btn" disabled={busy} onClick={() => void run("owner_decide_data_deletion", { target_request_id: item.id, target_decision: "stop" })} type="button">Stop this deletion</button> : null}
        </div>
      ))}
    </section>
  );
}
