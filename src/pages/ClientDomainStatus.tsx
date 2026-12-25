import { useEffect, useState } from "react";
import { ArrowLeft, Check, CheckCircle2, CircleAlert, Clock3, Globe2, RefreshCcw, ShieldAlert } from "lucide-react";
import { DomainNameFinder } from "../components/DomainNameFinder";
import { domainSafetyRules, getDomainGuide, readDnsInstructions } from "../lib/domainGuides";
import { clientDomainPolicy } from "../lib/appConfig";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";

type Domain = {
  id: string;
  domain_name: string;
  status: string;
  automation_state: string;
  automation_enabled: boolean;
  dns_status: string;
  ssl_status: string;
  last_checked_at: string | null;
  next_check_at: string | null;
  automation_error: string | null;
  action_required_message: string | null;
  dns_instructions: string | null;
  registrar_name: string | null;
  dns_provider: string | null;
  requested_at: string;
};

const PAGE_SIZE = 50;

function label(state: string) {
  return state.replaceAll("_", " ");
}

export function ClientDomainStatus() {
  const [domains, setDomains] = useState<Domain[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);

  async function fetchPage(cursor?: { requested_at: string; id: string }) {
    if (!supabase) return { rows: [] as Domain[], error: "Domain status is temporarily unavailable." };
    const result = await supabase.rpc("current_client_domain_page", {
      target_limit: PAGE_SIZE,
      target_cursor_requested_at: cursor?.requested_at ?? null,
      target_cursor_id: cursor?.id ?? null,
    });
    return {
      rows: (result.data || []) as Domain[],
      error: result.error ? "Domain status could not be loaded right now." : "",
    };
  }

  async function load() {
    setLoading(true);
    setError("");
    if (!isSupabaseConfigured || !supabase) {
      setError("Domain status is temporarily unavailable.");
      setLoading(false);
      return;
    }
    const session = await supabase.auth.getSession();
    if (!session.data.session?.user) {
      window.location.replace("/portal/login");
      return;
    }
    const page = await fetchPage();
    if (page.error) {
      setError(page.error);
      setLoading(false);
      return;
    }
    setDomains(page.rows);
    setHasMore(page.rows.length === PAGE_SIZE);
    setLoading(false);
  }

  async function loadOlderDomains() {
    const last = domains.at(-1);
    if (!last || loadingMore) return;
    setLoadingMore(true);
    setError("");
    const page = await fetchPage({ requested_at: last.requested_at, id: last.id });
    if (page.error) setError(page.error);
    else {
      setDomains((current) => [...current, ...page.rows]);
      setHasMore(page.rows.length === PAGE_SIZE);
    }
    setLoadingMore(false);
  }

  // Initial-load effect intentionally runs once; refreshes are explicit user actions.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, []);

  async function recheck(domain: Domain) {
    if (!supabase) return;
    setBusy(domain.id);
    setError("");
    setNotice("");
    const result = await supabase.rpc("current_client_request_domain_recheck", { target_domain_id: domain.id });
    if (result.error) setError("Terium could not queue a fresh domain check right now. Please try again shortly.");
    else {
      setNotice(`Terium queued a fresh DNS and SSL check for ${domain.domain_name}.`);
      await load();
    }
    setBusy(null);
  }

  return (
    <main className="nxq-page">
      <section className="portal-shell domain-guide-page">
        <div className="panel-title panel-title-row">
          <div className="panel-title">
            <Globe2 size={22} />
            <div>
              <p className="eyebrow">Guided domain connection</p>
              <h1>Domain status</h1>
              <p className="subtle">Terium Web checks DNS and SSL automatically. If your registrar needs you, the exact next action stays here.</p>
              <p className="subtle">{clientDomainPolicy.summary}</p>
            </div>
          </div>
          <a className="icon-btn" href="/client/settings"><ArrowLeft size={16} /> Settings</a>
        </div>

        {error ? <div className="auth-error" role="alert">{error}</div> : null}
        {notice ? <div className="auth-success" role="status">{notice}</div> : null}
        {loading ? <div className="empty-state" role="status">Loading domain status...</div> : null}
        {!loading && domains.length === 0 ? (
          <div className="empty-state">
            <Globe2 size={22} />
            <strong>No domain submitted yet</strong>
            <p>Already own a domain? Enter it on your dashboard, under Domain setup, and we connect it for you. If you don't have one, find a name below and buy it in your own name at any domain company, then enter it there. Terium Web does not sell, register, own or renew domains today, and never asks for your password there.</p>
            <a className="wide-btn" href="/client#domain-setup" style={{ width: "auto" }}>Connect my domain</a>
          </div>
        ) : null}

        {!loading && !error && !domains.some((domain) => domain.status !== "failed") ? <DomainNameFinder /> : null}

        <div className="domain-guide-list">
          {domains.map((domain) => {
            const denied = domain.status === "failed";
            const instructions = readDnsInstructions(domain.dns_instructions);
            const connected = !denied && domain.automation_state === "connected" && ["active", "ready"].includes(domain.ssl_status);
            const action = !denied && !connected && (domain.automation_state === "action_required" || Boolean(domain.action_required_message));
            const guide = getDomainGuide(domain.registrar_name, domain.dns_provider);
            return (
              <article className={`panel domain-guide-card ${connected ? "connected" : action ? "action-required" : "checking"}`} key={domain.id}>
                <div className="panel-title panel-title-row">
                  <div className="panel-title">
                    {connected ? <CheckCircle2 size={21} /> : action ? <CircleAlert size={21} /> : <RefreshCcw size={21} />}
                    <div>
                      <strong>{domain.domain_name}</strong>
                      <p className="subtle">DNS {label(domain.dns_status)} · SSL {label(domain.ssl_status)}</p>
                    </div>
                  </div>
                  <span className="status-summary">{denied ? "stopped" : connected ? "connected" : action ? "action required" : "Terium checking"}</span>
                </div>

                {connected ? (
                  <div className="domain-success-state">
                    <CheckCircle2 size={19} />
                    <div><strong>Connection complete</strong><p>DNS and SSL evidence are ready. Terium will keep monitoring the domain.</p></div>
                  </div>
                ) : null}

                {action ? (
                  <section className="domain-action-panel">
                    <div className="panel-title"><CircleAlert size={19} /><div><span className="journey-kicker">Your action</span><strong>{domain.action_required_message || "Update the requested DNS record"}</strong></div></div>

                    {guide ? (
                      <div className="domain-provider-path">
                        <span>In {guide.provider}, open:</span>
                        <ol aria-label={`${guide.provider} navigation path`}>
                          {guide.openPath.map((step) => <li key={step}>{step}</li>)}
                        </ol>
                        <p>Make the Terium Web-provided change in <strong>{guide.recordArea}</strong>.</p>
                      </div>
                    ) : (
                      <p>Sign in to the company where your DNS is managed, open the DNS records for this domain, and use the exact Terium Web instructions below.</p>
                    )}

                    {domain.dns_instructions ? (
                      <div className="domain-exact-instructions">
                        <span>Exact Terium Web instructions</span>
                        {instructions.records.length ? (
                          <table className="domain-record-table">
                            <thead><tr><th scope="col">Type</th><th scope="col">Name</th><th scope="col">Value</th></tr></thead>
                            <tbody>{instructions.records.map((record) => <tr key={`${record.type}-${record.name}`}><td data-label="Type">{record.type}</td><td data-label="Name">{record.name}</td><td data-label="Value">{record.value}</td></tr>)}</tbody>
                          </table>
                        ) : null}
                        {instructions.rest ? <pre>{instructions.rest}</pre> : null}
                      </div>
                    ) : (
                      <div className="auth-error">The exact DNS record is still being prepared. Do not guess or change records yet.</div>
                    )}

                    <details className="domain-safety-details">
                      <summary><ShieldAlert size={17} /> Protect your website and email</summary>
                      <ul>{domainSafetyRules.map((rule) => <li key={rule}><Check size={15} /> {rule}</li>)}</ul>
                    </details>
                  </section>
                ) : null}

                {denied ? <p>We stopped this domain, so it isn't connected to your website. Send us a message if you think that's a mistake, or enter a different domain from your dashboard.</p> : null}

                {!connected && !action && !denied ? (
                  <div className="domain-checking-state">
                    <Clock3 size={18} />
                    <div><strong>Terium Web is checking automatically</strong><p>No change is required unless this card switches to Action required.</p></div>
                  </div>
                ) : null}

                {domain.automation_error && !action && !denied ? <p className="subtle">Last automatic check needs another retry. Terium will keep the detailed provider error internal.</p> : null}
                <div className="domain-meta-grid">
                  <span><strong>Registrar</strong>{domain.registrar_name || "Not specified"}</span>
                  <span><strong>DNS provider</strong>{domain.dns_provider || "Not specified"}</span>
                  <span><strong>Last checked</strong>{domain.last_checked_at ? new Date(domain.last_checked_at).toLocaleString() : "Not checked yet"}</span>
                  <span><strong>Next automatic check</strong>{domain.next_check_at ? new Date(domain.next_check_at).toLocaleString() : "Not scheduled"}</span>
                </div>
                <button className="wide-btn" type="button" disabled={busy === domain.id || !domain.automation_enabled || connected || denied} onClick={() => void recheck(domain)}>
                  <RefreshCcw size={16} /> {busy === domain.id ? "Queuing fresh check..." : connected ? "Domain connected" : "I made the change — check again"}
                </button>
              </article>
            );
          })}
        </div>
        {hasMore ? <button className="wide-btn" type="button" disabled={loadingMore} onClick={() => void loadOlderDomains()}>{loadingMore ? "Loading older domains..." : "Load older domains"}</button> : null}
      </section>
    </main>
  );
}
