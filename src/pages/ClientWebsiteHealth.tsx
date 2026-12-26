import { useEffect, useMemo, useState } from "react";
import { Activity, ArrowLeft, CheckCircle2, ExternalLink, RefreshCcw, ShieldCheck, TriangleAlert } from "lucide-react";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";

type ProductMembership = {
  product_slug: string;
  product_name: string;
  membership_status: string;
  product_role: string;
};

type RecentCheck = {
  task_type: string;
  status: string;
  checked_at: string;
  result?: Record<string, unknown>;
  last_error?: string | null;
};

type HealthData = {
  client_id: string;
  client_code: string | null;
  business_name: string;
  client_status: string;
  nxq_id: string | null;
  nxq_account_status: string | null;
  assurance_level: number;
  email_verified: boolean;
  phone_verified: boolean;
  product_memberships: ProductMembership[];
  project_id: string | null;
  project_stage: string | null;
  website_status: string | null;
  production_url: string | null;
  deployment_status: string | null;
  maintenance_status: string | null;
  last_maintenance_at: string | null;
  latest_maintenance_error: string | null;
  open_alerts: number;
  high_alerts: number;
  health: string;
  recent_checks: RecentCheck[];
};

function pretty(value: string | null | undefined) {
  return (value || "Not available").replaceAll("_", " ");
}

function formatTime(value: string | null | undefined) {
  if (!value) return "Not yet";
  return new Date(value).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

const HEALTH_WORDS: Record<string, { title: string; detail: string }> = {
  healthy: { title: "Everything looks good", detail: "We watch your website, and nothing needs attention right now." },
  needs_attention: { title: "We found a problem", detail: "We are already working on it. You do not have to do anything." },
  watching: { title: "We are keeping an eye on something", detail: "One of our checks looked off. We tell you if it needs you." },
  live_monitoring_setup: { title: "Your website is live", detail: "We are switching on the regular checks. They show up below once they run." },
  setting_up: { title: "Your website is not live yet", detail: "The regular checks start when it goes live." },
};

// The names our checks have inside the system, in words. A new kind of check that is not listed still shows, with its own name.
const CHECK_WORDS: Record<string, string> = { completed: "Done", failed: "Trying again", queued: "Waiting", running: "Running now" };

export function ClientWebsiteHealth() {
  const [data, setData] = useState<HealthData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function load() {
    setLoading(true);
    setError("");

    if (!isSupabaseConfigured || !supabase) {
      setError("Website health is temporarily unavailable.");
      setLoading(false);
      return;
    }

    const sessionResult = await supabase.auth.getSession();
    if (!sessionResult.data.session) {
      window.location.replace("/portal/login");
      return;
    }

    const result = await supabase.rpc("current_client_operational_health");
    if (result.error) setError("Website health could not be loaded right now.");
    else setData(result.data as HealthData);
    setLoading(false);
  }

  useEffect(() => {
    void load();
  }, []);

  const healthTone = useMemo(() => {
    if (!data) return "info";
    if (data.health === "healthy") return "success";
    if (data.health === "needs_attention") return "danger";
    if (data.health === "watching") return "warning";
    return "info";
  }, [data]);

  const healthWords = HEALTH_WORDS[data?.health ?? ""] ?? HEALTH_WORDS.setting_up;

  return (
    <main className="nxq-page">
      <section className="portal-shell">
        <div className="panel-title panel-title-row">
          <div className="panel-title">
            <Activity size={24} />
            <div>
              <h1>Website health</h1>
              <p className="subtle">Is your website up, and what did we check?</p>
            </div>
          </div>
          <div style={{ display: "flex", gap: ".6rem", flexWrap: "wrap" }}>
            <button className="icon-btn" type="button" onClick={() => void load()} disabled={loading}>
              <RefreshCcw size={16} /> Refresh
            </button>
            <a className="icon-btn" href="/client"><ArrowLeft size={16} /> Back to portal</a>
          </div>
        </div>

        {error ? <div className="auth-error" role="alert">{error}</div> : null}
        {loading ? <div className="empty-state" role="status">Loading website health...</div> : null}

        {!loading && data ? (
          <>
            <section className={`notice-card portal-decision-notice ${healthTone}`}>
              <div className="panel-title">
                {data.health === "healthy" ? <CheckCircle2 size={22} /> : <TriangleAlert size={22} />}
                <div>
                  <strong>{healthWords.title}</strong>
                  <p>{healthWords.detail}</p>
                </div>
              </div>
            </section>

            <div className="owner-detail-grid" style={{ marginTop: "1rem" }}>
              <section className="panel">
                <ShieldCheck size={20} />
                <h2>Website</h2>
                <p className="subtle">{data.deployment_status === "published" ? "Online" : "Not online yet"}</p>
                <p className="subtle">Open problems: {data.open_alerts}</p>
                <p className="subtle">Last check-up: {formatTime(data.last_maintenance_at)}</p>
                {data.latest_maintenance_error ? <p className="subtle">The last check-up did not finish. We try again by ourselves.</p> : null}
                {data.production_url ? (
                  <a className="wide-btn" href={data.production_url} target="_blank" rel="noreferrer">
                    <ExternalLink size={16} /> Open live website
                  </a>
                ) : null}
              </section>
            </div>

            <section className="panel panel-wide" style={{ marginTop: "1rem" }}>
              <div className="panel-title">
                <Activity size={20} />
                <div>
                  <h2>Latest checks</h2>
                  <p className="subtle">Every check we really ran, newest first.</p>
                </div>
              </div>
              {data.recent_checks.length === 0 ? (
                <div className="empty-state">No checks yet.</div>
              ) : (
                <div style={{ display: "grid", gap: ".7rem" }}>
                  {data.recent_checks.map((check, index) => (
                    <article className="owner-message-card" key={`${check.task_type}-${check.checked_at}-${index}`}>
                      <strong>{pretty(check.task_type)}</strong>
                      <span className="subtle">{CHECK_WORDS[check.status] ?? pretty(check.status)} · {formatTime(check.checked_at)}</span>
                      {check.last_error ? <span className="subtle">This one did not finish. We try again by ourselves.</span> : null}
                    </article>
                  ))}
                </div>
              )}
            </section>
          </>
        ) : null}
      </section>
    </main>
  );
}