import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabaseClient";
import { plainError } from "../lib/plainError";

type OwnerDomain = { id: string; domain_name: string; status: string; automation_state: string; clients: { business_name: string } | null };

/** Domains connect by themselves. This is the one thing left for the owner: stop one that turns out to be a problem, or allow it again. */
export function OwnerClientDomains() {
  const [domains, setDomains] = useState<OwnerDomain[]>([]);
  const [openId, setOpenId] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    if (!supabase) return;
    const result = await supabase.from("client_domains").select("id, domain_name, status, automation_state, clients(business_name)").order("requested_at", { ascending: false }).limit(200);
    if (result.error) setError("The domains could not be loaded right now.");
    else setDomains((result.data || []) as unknown as OwnerDomain[]);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function change(domain: OwnerDomain, stop: boolean) {
    if (!supabase) return;
    setBusy(true); setError(""); setMessage("");
    const result = await supabase.rpc("owner_set_client_domain_stopped", { target_domain_id: domain.id, stop_domain: stop, reason_text: reason.trim() });
    if (result.error) setError(result.error.code === "PGRST202" ? "This button needs a database update that is not on yet." : plainError(result.error.message));
    else { setMessage(String((result.data as { message?: string } | null)?.message || "Done.")); setOpenId(""); setReason(""); await load(); }
    setBusy(false);
  }

  return (
    <section className="panel panel-wide" data-testid="owner-domains">
      <div className="panel-title"><h2>Client domains</h2></div>
      <p className="subtle">Domains connect by themselves once they point at the client's website. You only need this to stop one.</p>
      {error ? <div className="notice-card error" role="alert">{error}</div> : null}
      {message ? <div className="notice-card success" role="status">{message}</div> : null}
      {domains.length === 0 ? <p className="subtle">No client domains yet.</p> : domains.map((domain) => {
        const stopped = domain.status === "failed";
        const open = openId === domain.id;
        return (
          <article className="approval-card" key={domain.id}>
            <div className="approval-top"><span>{domain.domain_name}</span></div>
            <p className="subtle">{domain.clients?.business_name || "Client"} · {stopped ? "stopped" : domain.automation_state === "connected" ? "live" : "connecting"}</p>
            <button className="icon-btn" type="button" aria-expanded={open} onClick={() => { setOpenId(open ? "" : domain.id); setReason(""); }}>{stopped ? "Allow again" : "Stop this domain"}</button>
            {open ? (
              <>
                <label className="field">Why?<input type="text" maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
                <p className="subtle">{stopped ? "It starts connecting again within a few minutes." : "The domain comes off their website within a few minutes. The website stays up on its Netlify address."}</p>
                <button className="wide-btn" type="button" disabled={busy || !reason.trim()} onClick={() => void change(domain, !stopped)}>{busy ? "Saving..." : stopped ? `Allow ${domain.domain_name}` : `Stop ${domain.domain_name}`}</button>
              </>
            ) : null}
          </article>
        );
      })}
    </section>
  );
}
