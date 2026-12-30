import { plainError } from "../lib/plainError";
import { useEffect, useState } from "react";
import { AlertTriangle, ArrowLeft, CheckCircle2, RefreshCcw, RotateCcw, ShieldAlert } from "lucide-react";
import { type ExceptionItem } from "../lib/ownerExceptions"; // source: "maintenance" | "automation" | string
import { readOwnerExceptions, type OwnerExceptions } from "../lib/ownerExceptionsRead";
import { supabase } from "../lib/supabaseClient";
import { OwnerChangeRequests } from "../components/OwnerChangeRequests";
import { OwnerSiteLooks } from "../components/OwnerSiteLooks";
import { OwnerRedesignRequests } from "../components/OwnerRedesignRequests";

function formatTime(value?: string) {
  if (!value) return "Unknown time";
  return new Date(value).toLocaleString([], { dateStyle: "short", timeStyle: "short" });
}

export function OwnerExceptionCenter() {
  const [data, setData] = useState<OwnerExceptions | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [actionId, setActionId] = useState("");

  async function load() {
    setLoading(true);
    setError("");

    const { data: found, failed } = await readOwnerExceptions();
    if (found) setData(found);
    setError(failed);
    setLoading(false);
  }

  async function retryException(item: ExceptionItem) {
    if (!supabase || !["automation", "maintenance"].includes(item.source)) return;
    setActionId(item.id);
    setError("");
    setNotice("");
    const result = item.source === "automation"
      ? await supabase.rpc("owner_retry_automation_exception", { target_job_id: item.id })
      : await supabase.rpc("owner_retry_maintenance_exception", { target_alert_id: item.id });
    setActionId("");
    if (result.error) {
      setError(`Retry could not be queued: ${plainError(result.error.message)}`);
      return;
    }
    setNotice(`${item.business_name || "Client"}: ${item.type.replaceAll("_", " ")} was safely requeued.`);
    await load();
  }

  useEffect(() => {
    void load();
  }, []);

  const card = (item: ExceptionItem) => (
    <article className="owner-message-card" key={`${item.source}-${item.id}`}>
      <div className="panel-title panel-title-row">
        <div>
          <strong>{item.business_name || "Unknown client"}</strong>
          <div className="subtle">{item.title}</div>
        </div>
        <span className="status-chip">{item.severity}</span>
      </div>
      <p>{item.summary}</p>
      <p className="subtle">
        {item.source === "automation" ? "Next step: press \"Retry safely\". Every safety check runs again." : null}
        {item.source === "maintenance" ? "Next step: press \"Retry safely\". This goes away once the check passes." : null}
        {item.source === "runtime" ? "The database could not reach the server functions. Jobs wait and lose nothing. If this stays for an hour, tell Claude." : null}
        {item.source === "escalation" && item.type.startsWith("client_file_") ? <>Next step: <a href="/owner/files">open Client files</a>. The file is locked, so nothing is urgent.</> : null}
        {item.source === "escalation" && !item.type.startsWith("client_file_") ? "Next step: look at what it says above, or ask Claude about it." : null}
        {item.source === "seo_publish" ? "Next step: check Automation Health for its matching SEO worker job. Production remains unchanged while this run is blocked." : null}
        {item.source === "change_request" ? "Next step: review the requested risk and missing information. Unsafe or ambiguous changes are never force-published." : null}
      </p>
      <div className="subtle">
        Source: {item.source} · Type: {item.type}
        {typeof item.attempts === "number" ? ` · Attempts: ${item.attempts}/${item.max_attempts ?? "?"}` : ""}
        {item.execution_target ? ` · Lane: ${item.execution_target}` : ""}
        {` · ${formatTime(item.created_at)}`}
      </div>
      {["automation", "maintenance"].includes(item.source) ? (
        <div style={{ marginTop: ".7rem" }}>
          <button className="icon-btn" type="button" disabled={actionId === item.id} onClick={() => void retryException(item)}>
            <RotateCcw size={15} /> {actionId === item.id ? "Queueing…" : "Retry safely"}
          </button>
        </div>
      ) : null}
    </article>
  );

  return (
    <main className="nxq-page">
      <section className="portal-shell">
        <div className="panel-title panel-title-row">
          <div className="panel-title">
            <ShieldAlert size={24} />
            <div>
              <h1>Terium Exception Center</h1>
              <p className="subtle">The owner view for things automation could not safely finish on its own.</p>
            </div>
          </div>
          <div style={{ display: "flex", gap: ".6rem", flexWrap: "wrap" }}>
            <button className="icon-btn" type="button" onClick={() => void load()} disabled={loading}>
              <RefreshCcw size={16} /> Refresh
            </button>
            <a className="icon-btn" href="/owner"><ArrowLeft size={16} /> Back to owner</a>
          </div>
        </div>

        {error ? <div className="auth-error" role="alert">{error}</div> : null}
        {notice ? <div className="notice-card success" role="status">{notice}</div> : null}
        {loading ? <div className="empty-state">Loading operational health...</div> : null}

        {!loading && data ? (
          <>
            <div className="owner-detail-grid">
              <section className="panel">
                <CheckCircle2 size={22} />
                <h2>{data.healthyClients}</h2>
                <p className="subtle">Healthy clients</p>
              </section>
              <section className="panel">
                <RotateCcw size={22} />
                <h2>{data.autoRetrying}</h2>
                <p className="subtle">Auto-retrying now</p>
              </section>
              <section className="panel">
                <AlertTriangle size={22} />
                <h2>{data.act.length}</h2>
                <p className="subtle">Needs owner attention</p>
              </section>
            </div>

            <OwnerChangeRequests fallback={<OwnerRedesignRequests />} />
            <OwnerSiteLooks />

            <section className="panel panel-wide" style={{ marginTop: "1rem" }}>
              <div className="panel-title">
                <ShieldAlert size={20} />
                <div>
                  <h2>Exceptions</h2>
                  <p className="subtle">What Terium tried and could not finish by itself.</p>
                </div>
              </div>

              {data.act.length === 0 ? <div className="empty-state">Nothing needs you right now.</div> : <div className="exception-list">{data.act.map(card)}</div>}
              {data.waiting.length ? (
                <details className="exception-more">
                  <summary>Waiting by itself ({data.waiting.length})</summary>
                  <p className="subtle">Nothing for you to do. These go on when the client's plan or payment allows it, or when the next check passes.</p>
                  <div className="exception-list">{data.waiting.map(card)}</div>
                </details>
              ) : null}
              {data.tests.length ? (
                <details className="exception-more">
                  <summary>Test accounts ({data.tests.length})</summary>
                  <p className="subtle">Made-up clients. They are not counted above.</p>
                  <div className="exception-list">{data.tests.map(card)}</div>
                </details>
              ) : null}
            </section>
            <section className="panel panel-wide">
              <div className="panel-title panel-title-row">
                <div><h2>Recovery controls</h2><p className="subtle">Retries re-run the original safety gates. Nothing here can mark a job successful, merge production, or bypass approval.</p></div>
                <a className="icon-btn" href="/owner/automation-health">Open automation health</a>
              </div>
            </section>
          </>
        ) : null}
      </section>
    </main>
  );
}
