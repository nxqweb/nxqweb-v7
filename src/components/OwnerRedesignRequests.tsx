import { useEffect, useState } from "react";
import { Hammer } from "lucide-react";
import { supabase } from "../lib/supabaseClient";

// Owner card for finding F13: a client's "Redesign my website" request that ended "blocked" (sent to owner review) and had no owner screen.
// Reads and approves through two owner-only database functions (draft migration 16). Approving does NOT publish anything: it lets the normal scheduled lane start a rebuild
// (the builder re-reads the client's saved logo and background), and the owner publication gate is unchanged.
type BlockedRedesign = {
  id: string;
  request_code: string;
  client_id: string;
  business_name: string;
  title: string;
  description: string;
  reason: string;
  created_at: string;
  client_ready: boolean;
  build_running: boolean;
};

export function OwnerRedesignRequests() {
  const [items, setItems] = useState<BlockedRedesign[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [note, setNote] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function load() {
    if (!supabase) { setError("The owner service is not configured."); setLoading(false); return; }
    setLoading(true);
    const result = await supabase.rpc("owner_list_blocked_redesign_requests");
    setLoading(false);
    if (result.error) { setError("Redesign requests could not be loaded. Nothing was changed."); return; }
    setError("");
    setItems(Array.isArray(result.data) ? (result.data as BlockedRedesign[]) : []);
  }

  async function approve(item: BlockedRedesign) {
    if (!supabase || busyId) return;
    if (!window.confirm(`Start a rebuild for ${item.business_name}? Nothing is published. You still approve any publish yourself.`)) return;
    setBusyId(item.id); setError(""); setMessage("");
    const result = await supabase.rpc("owner_approve_redesign_rebuild", { target_request_id: item.id, target_note: note.trim() || null });
    setBusyId("");
    if (result.error) { setError("The rebuild could not be approved. Nothing was changed."); return; }
    setNote("");
    setMessage(`${item.business_name}: rebuild approved. The next scheduled run starts it (about 5 minutes) if no other build is running.`);
    await load();
  }

  useEffect(() => { void load(); }, []);

  return (
    <section className="panel panel-wide" style={{ marginTop: "1rem" }}>
      <div className="panel-title">
        <Hammer size={20} />
        <div>
          <h2>Redesign requests waiting for you</h2>
          <p className="subtle">A client asked for a redesign and it was sent to owner review. Approving starts a rebuild; nothing is published without your usual approval.</p>
        </div>
      </div>
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      {message ? <p className="subtle" role="status">{message}</p> : null}
      {loading ? <p className="subtle">Loading...</p> : items.length === 0 ? <p className="subtle">No redesign request is waiting.</p> : (
        <>
          <label className="auth-label" htmlFor="redesign-note">Note for the record (optional)</label>
          <input className="auth-input" id="redesign-note" maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} />
          {items.map((item) => (
            <article className="panel" key={item.id} style={{ marginTop: "0.75rem" }}>
              <h3>{item.business_name} <small>{item.request_code}</small></h3>
              <p>{item.title}</p>
              <p className="subtle">{item.description}</p>
              <p className="subtle">Why it is waiting: {item.reason}</p>
              {!item.client_ready ? <p className="subtle">This client is not approved or active, so a rebuild cannot start.</p> : null}
              {item.build_running ? <p className="subtle">A build is already running for this site. Approve after it finishes.</p> : null}
              <button className="icon-btn" type="button" disabled={Boolean(busyId) || !item.client_ready || item.build_running} onClick={() => void approve(item)}>
                {busyId === item.id ? "Approving..." : "Approve and rebuild"}
              </button>
            </article>
          ))}
        </>
      )}
    </section>
  );
}
