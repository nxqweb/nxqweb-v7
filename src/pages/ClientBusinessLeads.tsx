import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, CircleAlert, Phone, RefreshCcw, Target } from "lucide-react";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";
import { PlacePick } from "../components/PlacePick";
import { isMainLogin, mayChange } from "../lib/staffAccess";
import { whyNot } from "../lib/whyNot";

type Lead = {
  id: string;
  lead_code: string;
  status: string;
  urgency: string;
  service_key: string | null;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  message: string | null;
  lead_score: number;
  created_at: string;
  location_id?: string | null; // draft 90
};

type LeadPage = { rows?: Lead[]; has_more?: boolean; next_offset?: number };

const statuses = ["new", "contacted", "qualified", "won", "lost", "spam", "archived"];
const statusLabel = (status: string) => (status ? status[0].toUpperCase() + status.slice(1).replaceAll("_", " ") : "");
const PAGE_SIZE = 50;

export function ClientBusinessLeads() {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState("open");
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [verified, setVerified] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [nextOffset, setNextOffset] = useState(0);
  const [busyId, setBusyId] = useState("");

  const load = useCallback(async (view: string, append = false, offset = 0) => {
    if (append) setLoadingMore(true);
    else {
      setLoading(true);
      setVerified(false);
    }
    setError("");

    if (!isSupabaseConfigured || !supabase) {
      setError("Lead data is temporarily unavailable. No lead records were changed.");
      setLoading(false);
      setLoadingMore(false);
      return;
    }

    const sessionResult = await supabase.auth.getSession();
    if (!sessionResult.data.session) {
      window.location.replace("/portal/login");
      return;
    }

    const result = await supabase.rpc("current_client_leads_page", {
      target_view: view,
      page_limit: PAGE_SIZE,
      page_offset: offset,
    });

    if (result.error) {
      setError("Lead data could not be verified right now. Existing lead records were left unchanged.");
    } else {
      const page = (result.data || {}) as LeadPage;
      const rows = page.rows || [];
      setLeads((current) => append ? [...current, ...rows] : rows);
      setHasMore(Boolean(page.has_more));
      setNextOffset(Number(page.next_offset ?? offset + rows.length));
      setVerified(true);
    }

    setLoading(false);
    setLoadingMore(false);
  }, []);

  useEffect(() => { void load(filter, false, 0); }, [filter, load]);

  async function setStatus(lead: Lead, status: string) {
    if (!supabase || status === lead.status || busyId) return;
    setBusyId(lead.id);
    setError("");
    setNotice("");

    const result = await supabase.rpc("current_client_update_lead_status", {
      target_lead_id: lead.id,
      target_status: status,
    });

    setBusyId("");

    if (result.error) {
      setError(whyNot(result.error, "That lead status could not be updated. The previous status was kept."));
      return;
    }

    setNotice(`${lead.lead_code} moved to ${status.replaceAll("_", " ")}.`);
    await load(filter, false, 0);
  }

  return (
    <main className="nxq-page">
      <section className="portal-shell">
        <div className="panel-title panel-title-row">
          <div className="panel-title"><Target size={22}/><div><h1>Leads</h1><p className="subtle">Website inquiries, urgency, qualification, and conversion status.</p></div></div>
          <div className="client-control-row">{isMainLogin() ? <a className="icon-btn" href="/client/business"><ArrowLeft size={16}/> Business</a> : null}<button className="icon-btn" disabled={loading || loadingMore} onClick={() => void load(filter, false, 0)} type="button"><RefreshCcw size={16}/> Refresh</button></div>
        </div>

        {error ? <div className="auth-error" role="alert">{error}</div> : null}
        {notice ? <div className="auth-success">{notice}</div> : null}

        <div className="panel panel-wide"><label>View <select className="auth-input" disabled={loading || loadingMore || Boolean(busyId)} value={filter} onChange={(event) => setFilter(event.target.value)}><option value="open">Open leads</option><option value="all">All leads</option>{statuses.map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}</select></label></div>

        {loading ? <div className="empty-state" role="status">Loading your leads...</div> : null}

        {!loading && verified ? <div style={{ display: "grid", gap: "1rem" }}>{leads.length === 0 ? <div className="empty-state">No leads in this view yet.</div> : leads.map((lead) => <article className="panel" key={lead.id}><div className="panel-title panel-title-row"><div><strong>{lead.contact_name || "Website visitor"}</strong><p className="subtle">{lead.lead_code} · {new Date(lead.created_at).toLocaleString()} · Score {lead.lead_score}</p></div>{["urgent", "emergency"].includes(lead.urgency) ? <span className="status-summary"><CircleAlert size={15}/> {statusLabel(lead.urgency)}</span> : null}</div>{lead.service_key ? <p><strong>Service:</strong> {lead.service_key}</p> : null}{lead.message ? <p>{lead.message}</p> : null}<p className="subtle">{lead.contact_email || ""}{lead.contact_email && lead.contact_phone ? " · " : ""}{lead.contact_phone || ""}</p><div className="client-control-row">{lead.contact_phone ? <a className="icon-btn" href={`tel:${lead.contact_phone}`}><Phone size={15}/> Call</a> : null}<select aria-label={`Status for ${lead.lead_code}`} className="auth-input" disabled={Boolean(busyId) || lead.status === "archived" || !mayChange("leads")} value={lead.status} onChange={(event) => void setStatus(lead, event.target.value)}>{statuses.map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}</select></div><PlacePick about={lead.lead_code} id={lead.id} place={lead.location_id} what="lead" />{busyId === lead.id ? <p className="subtle">Saving securely...</p> : null}</article>)}{hasMore ? <button className="wide-btn" disabled={loadingMore || Boolean(busyId)} onClick={() => void load(filter, true, nextOffset)} type="button">{loadingMore ? "Loading…" : "Load more leads"}</button> : null}</div> : null}
      </section>
    </main>
  );
}
