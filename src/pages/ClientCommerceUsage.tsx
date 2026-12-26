import { useEffect, useState } from "react";
import { Gauge, RefreshCcw } from "lucide-react";
import { CommerceNav } from "../components/CommerceNav";
import { startingProducts } from "../lib/accountUsage";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";

type UsageSummary = {
  tier_key: string;
  monthly_product_limit: number;
  monthly_image_limit: number;
  max_image_bytes: number;
  products_used: number;
  images_used: number;
  products_remaining: number;
  images_remaining: number;
  resets_at: string;
  products_total?: number;
  start_products_left?: number;
};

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
        height: "10px",
        borderRadius: "999px",
        overflow: "hidden",
        border: 0,
        background: "var(--fill)",
        margin: "0.9rem 0",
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

export function ClientCommerceUsage() {
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [verified, setVerified] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    void loadUsage();
  }, []);

  async function loadUsage() {
    setLoading(true);
    setVerified(false);
    setError("");

    if (!isSupabaseConfigured || !supabase) {
      setUsage(null);
      setError("Commerce usage is temporarily unavailable. No allowance values are being shown until they can be verified.");
      setLoading(false);
      return;
    }

    const sessionResult = await supabase.auth.getSession();
    if (!sessionResult.data.session) {
      window.location.replace("/portal/login");
      return;
    }

    const result = await supabase.rpc("get_commerce_usage_summary", { target_client_id: null });
    if (result.error || !result.data) {
      setUsage(null);
      setError("Commerce usage could not be verified right now. Please refresh and try again.");
      setLoading(false);
      return;
    }

    setUsage(result.data as UsageSummary);
    setVerified(true);
    setLoading(false);
  }

  const starting = usage ? startingProducts(usage) : null;

  return (
    <main className="nxq-page">
      <section className="portal-shell">
        <div className="panel-title" style={{ alignItems: "flex-start" }}>
          <Gauge size={22} />
          <div>
            <h1>
              Your plan's limits
            </h1>
            <p className="subtle">How many products and photos you added this month, and how many your plan includes.</p>
          </div>
        </div>

        <CommerceNav />

        <button className="icon-btn" onClick={() => void loadUsage()} disabled={loading} type="button">
          <RefreshCcw size={16} /> {loading ? "Loading..." : "Refresh usage"}
        </button>

        {error ? <div className="auth-error" role="alert">{error}</div> : null}
        {loading ? <div className="empty-state">Loading your limits...</div> : null}

        {!loading && verified && usage ? (
          <div className="portal-grid" style={{ marginTop: "1rem" }}>
            <article className="panel">
              <h2>New products</h2>
              {starting ? <>
                <div className="status-summary"><strong>{starting.value} products</strong></div>
                <UsageBar used={usage.products_total ?? 0} limit={(usage.products_total ?? 0) + (usage.start_products_left ?? 0)} />
                <p className="subtle">{starting.note}</p>
              </> : <>
              <div className="status-summary">
                <strong>{usage.products_used} of {usage.monthly_product_limit} used</strong><br />
                {usage.products_remaining} remaining · {percent(usage.products_used, usage.monthly_product_limit)}%
              </div>
              <UsageBar used={usage.products_used} limit={usage.monthly_product_limit} />
              <p className="subtle">Editing an existing product or changing inventory does not use this allowance.</p>
              </>}
            </article>

            <article className="panel">
              <h2>Product images</h2>
              <div className="status-summary">
                <strong>{usage.images_used} of {usage.monthly_image_limit} used</strong><br />
                {usage.images_remaining} remaining · {percent(usage.images_used, usage.monthly_image_limit)}%
              </div>
              <UsageBar used={usage.images_used} limit={usage.monthly_image_limit} />
              <p className="subtle">Maximum image size: {Math.round(usage.max_image_bytes / 1048576)} MB.</p>
            </article>

            <article className="panel panel-wide">
              <h2>When the month starts again</h2>
              <p className="subtle">Your monthly numbers start again on {new Date(usage.resets_at).toLocaleDateString()}. You can always edit the products you have.</p>
            </article>
          </div>
        ) : null}
      </section>
    </main>
  );
}
