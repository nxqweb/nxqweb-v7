import { useCallback, useEffect, useState } from "react";
import { UserRound } from "lucide-react";
import type { StaffApi } from "../lib/bookingStaff";
import { cleanStaffName, friendlyStaffError, staffListMax, staffNameMax, type StaffMember } from "../lib/bookingStaffRules";

// One small card on the booking screen: the people who work for you. Names only for now; pausing hides a person from visitors later.
export function BookingStaffList({ api }: { api: StaffApi }) {
  const [people, setPeople] = useState<StaffMember[] | null>(null);
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: string; value: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const reload = useCallback(async () => { setPeople(await api.load()); }, [api]);
  useEffect(() => {
    let live = true;
    api.load().then((list) => { if (live) setPeople(list); }).catch(() => { if (live) setError("Your list could not be loaded right now. Please try again shortly."); });
    return () => { live = false; };
  }, [api]);

  async function run(action: () => Promise<void>, done: string) {
    setMessage(""); setError(""); setBusy(true);
    try { await action(); await reload(); setMessage(done); }
    catch (e) { setError(friendlyStaffError(e instanceof Error ? e.message : "")); }
    finally { setBusy(false); }
  }

  async function add() {
    const clean = cleanStaffName(name);
    if (!clean) { setError(friendlyStaffError("2 to 60")); return; }
    await run(async () => { await api.add(clean); setName(""); }, `${clean} was added.`);
  }

  async function saveEdit() {
    if (!editing) return;
    const clean = cleanStaffName(editing.value);
    if (!clean) { setError(friendlyStaffError("2 to 60")); return; }
    await run(async () => { await api.rename(editing.id, clean); setEditing(null); }, "Name saved.");
  }

  return (
    <section className="panel panel-wide" data-testid="booking-staff" aria-labelledby="staff-title">
      <h2 id="staff-title"><UserRound size={18} /> Your people</h2>
      <p className="subtle">List the people who take appointments. Visitors can pick one of the active people on your booking page, or choose Anyone. Pause someone who is away and they disappear from the picker.</p>
      {people === null ? <p className="subtle">Loading...</p> : people.length === 0 ? <p className="subtle">Nobody is listed yet.</p> : (
        <ul className="plain-list" data-testid="booking-staff-list">
          {people.map((p) => (
            <li key={p.id}>
              {editing?.id === p.id ? (
                <>
                  <label className="auth-label" htmlFor={`staff-edit-${p.id}`}><span>Name</span></label>
                  <input id={`staff-edit-${p.id}`} className="auth-input" maxLength={staffNameMax} value={editing.value} disabled={busy} onChange={(e) => setEditing({ id: p.id, value: e.target.value })} />
                  <button className="icon-btn" type="button" disabled={busy} onClick={() => void saveEdit()}>Save name</button>
                  <button className="icon-btn" type="button" disabled={busy} onClick={() => setEditing(null)}>Cancel</button>
                </>
              ) : (
                <>
                  <strong>{p.displayName}</strong> <span className="subtle">{p.status === "active" ? "Working" : "Paused"}</span>
                  <button className="icon-btn" type="button" disabled={busy} onClick={() => setEditing({ id: p.id, value: p.displayName })}>Rename</button>
                  <button className="icon-btn" type="button" disabled={busy} onClick={() => void run(() => api.setStatus(p.id, p.status === "active" ? "inactive" : "active"), p.status === "active" ? `${p.displayName} is paused.` : `${p.displayName} is working again.`)}>{p.status === "active" ? "Pause" : "Resume"}</button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <label className="auth-label" htmlFor="staff-new"><span>Add a person (up to {staffListMax})</span></label>
      <input id="staff-new" className="auth-input" maxLength={staffNameMax} value={name} disabled={people === null || busy} onChange={(e) => setName(e.target.value)} />
      <button className="wide-btn" type="button" disabled={people === null || busy} onClick={() => void add()}>{busy ? "Saving..." : "Add"}</button>
      {message ? <p className="subtle" role="status">{message}</p> : null}
      {error ? <p className="auth-error" role="alert">{error}</p> : null}
    </section>
  );
}
