import { plainError } from "../lib/plainError";
import { useEffect, useState } from "react";
import { ArrowLeft, Gauge, RefreshCcw } from "lucide-react";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";

type UsageSummary = {
  client_id: string;
  business_name: string;
  contact_email?: string | null;
  monthly_price?: number;
  tier_key: string;
  monthly_product_limit: number;
  monthly_image_limit: number;
  max_image_bytes: number;
  products_used: number;
  images_used: number;
  products_remaining: number;
  images_remaining: number;
  resets_at: string;
  has_override: boolean;
  // Only there once draft migration 77 is applied.
  products_total?: number;
  products_live?: number;
  live_product_limit?: number;
  live_product_override?: number | null;
  monthly_product_override?: number | null;
};

// How many products this store may show, and how many new ones a month. Empty = the normal number. Nothing is charged from here.
function StoreLimits({ row, onSaved }: { row: UsageSummary; onSaved: () => void }) {
  const [live, setLive] = useState(row.live_product_override?.toString() ?? "");
  const [monthly, setMonthly] = useState(row.monthly_product_override?.toString() ?? "");
  const [state, setState] = useState<"" | "saving" | "saved">("");
  const [error, setError] = useState("");
  async function save() {
    if (!supabase || state === "saving") return;
    const numbers = [live, monthly].map((value) => (value.trim() === "" ? null : Number(value)));
    if (numbers.some((value) => value !== null && (!Number.isInteger(value) || value < 1 || value > 10_000))) { setState(""); setError("Type a whole number from 1 to 10,000, or leave it empty for the normal number."); return; }
    setState("saving"); setError("");
    const result = await supabase.rpc("owner_set_store_limits", { target_client_id: row.client_id, live_products: numbers[0], monthly_products: numbers[1] });
    if (result.error) { setState(""); setError(`Not saved: ${plainError(result.error.message)}`); return; }
    setState("saved");
    onSaved();
  }
  return (
    <details className="status-summary">
      <summary>Give this store more room</summary>
      <label className="auth-label"><span>Products shown in the store (normally 500)</span><input className="auth-input" inputMode="numeric" onChange={(event) => setLive(event.target.value)} placeholder="500" value={live} /></label>
      <label className="auth-label"><span>New products a month (empty: what the plan gives)</span><input className="auth-input" inputMode="numeric" onChange={(event) => setMonthly(event.target.value)} placeholder="From the plan" value={monthly} /></label>
      <p className="subtle">Up to 10,000. This does not change what the client pays.</p>
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      <button className="icon-btn" disabled={state === "saving"} onClick={() => void save()} type="button">{state === "saving" ? "Saving..." : "Save limits"}</button> {state === "saved" ? <span role="status">Saved.</span> : null}
    </details>
  );
}

function percent(used: number, limit: number) {
  if (limit <= 0) return 100;
  return Math.min(Math.round((used / limit) * 100), 100);
}

function UsageBar({ used, limit }: { used: number; limit: number }) {
  const value = percent(used, limit);

  return (
    <div
      aria-label={`${value}% of allowance used`}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
      style={{
        width: "100%",
        height: "9px",
        borderRadius: "999px",
        overflow: "hidden",
        border: 0,
        background: "var(--fill)",
        marginTop: "0.75rem",
      }}
    >
      <div
        style={{
          width: `${value}%`,
          minWidth: value > 0 ? "8px" : 0,
          height: "100%",
          borderRadius: "inherit",
          background: "var(--tint)",
          transition: "width 180ms ease",
        }}
      />
    </div>
  );
}

export function OwnerCommerceUsage() {
  const [rows, setRows] = useState<UsageSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    void loadUsage();
  }, []);

  async function loadUsage(quiet = false) {
    if (!quiet) setLoading(true);
    setError("");

    if (!isSupabaseConfigured || !supabase) {
      setError("Commerce usage is unavailable because Supabase is not configured.");
      setLoading(false);
      return;
    }

    const result = await supabase.rpc("get_owner_commerce_usage_summaries");
    if (result.error) {
      setError(`Commerce usage failed to load: ${plainError(result.error.message)}`);
    } else {
      setRows((result.data as UsageSummary[]) || []);
    }
    setLoading(false);
  }

  return (
    <main className="nxq-page">
      <section className="portal-shell">
        <div className="panel-title panel-title-row" style={{ alignItems: "flex-start" }}>
          <div className="panel-title" style={{ alignItems: "flex-start" }}>
            <Gauge size={22} />
            <div>
              <h1>
                Commerce usage &amp; limits
              </h1>
              <p className="subtle">Monthly new-product and image allowances. Normal edits and inventory updates do not count.</p>
            </div>
          </div>
          <a className="icon-btn" href="/owner/commerce"><ArrowLeft size={16} /> Commerce overview</a>
        </div>

        <button className="icon-btn" type="button" onClick={() => void loadUsage()} disabled={loading}>
          <RefreshCcw size={16} /> {loading ? "Loading..." : "Refresh"}
        </button>

        {error ? <div className="auth-error">{error}</div> : null}
        {!loading && !error && rows.length === 0 ? <div className="status-summary">No Commerce clients are available yet.</div> : null}

        <div className="portal-grid" style={{ marginTop: "1rem" }}>
          {rows.map((row) => (
            <article className="panel" key={row.client_id}>
              <div className="panel-title panel-title-row">
                <div>
                  <h2>{row.business_name}</h2>
                  <p className="subtle">{row.contact_email || "No email"} · {row.tier_key} · ${Number(row.monthly_price || 0)}/mo</p>
                </div>
                <div className="status-summary">Resets {new Date(row.resets_at).toLocaleDateString()}</div>
              </div>

              <div className="status-summary">
                <strong>New products</strong><br />
                {row.products_used} of {row.monthly_product_limit} used · {row.products_remaining} remaining · {percent(row.products_used, row.monthly_product_limit)}%
                <UsageBar used={row.products_used} limit={row.monthly_product_limit} />
              </div>
              <div className="status-summary">
                <strong>Product images</strong><br />
                {row.images_used} of {row.monthly_image_limit} used · {row.images_remaining} remaining · {percent(row.images_used, row.monthly_image_limit)}%
                <UsageBar used={row.images_used} limit={row.monthly_image_limit} />
              </div>
              {typeof row.live_product_limit === "number" ? <>
                <div className="status-summary">
                  <strong>Products in the store</strong><br />
                  {(row.products_live ?? 0).toLocaleString()} of {row.live_product_limit.toLocaleString()} shown · {(row.products_total ?? 0).toLocaleString()} in total. The first 500 do not count as new products.
                  <UsageBar used={row.products_live ?? 0} limit={row.live_product_limit} />
                </div>
                <StoreLimits onSaved={() => void loadUsage(true)} row={row} />
              </> : null}
              <p className="subtle">Maximum image size: {Math.round(row.max_image_bytes / 1048576)} MB{row.has_override ? " · Owner override active" : ""}</p>
            </article>
          ))}
        </div>
      </section>
    </main>
  );
}
