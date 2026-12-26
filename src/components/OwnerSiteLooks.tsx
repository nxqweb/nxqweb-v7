import { useCallback, useEffect, useState } from "react";
import { Eye } from "lucide-react";
import { supabase } from "../lib/supabaseClient";
import { longDay } from "../lib/paymentDates";
import { plainError } from "../lib/plainError";
import { siteLookSettingsFromRow, type SiteLookSettings } from "../lib/firstLook";

// Owner card on /owner/exceptions: should clients look before their first website goes online, and who is looking now (draft 73).
export function OwnerSiteLooks() {
  const [value, setValue] = useState<SiteLookSettings | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const result = supabase ? await supabase.rpc("owner_site_looks") : null;
    if (!result || result.error?.code === "PGRST202") return;
    if (result.error) setFailed(true); else setValue(siteLookSettingsFromRow(result.data));
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function save(askFirst: boolean, days: number) {
    if (!supabase || busy) return;
    setBusy(true); setError("");
    const result = await supabase.rpc("owner_site_looks", { new_settings: { ask_first: askFirst, days } });
    setBusy(false);
    if (result.error) setError(plainError(result.error.message)); else setValue(siteLookSettingsFromRow(result.data));
  }
  async function putOnline(runId: string) {
    if (!supabase || busy) return;
    setBusy(true); setError("");
    const result = await supabase.rpc("owner_put_website_online", { target_run_id: runId });
    setBusy(false);
    if (result.error) setError(plainError(result.error.message)); else setValue(siteLookSettingsFromRow(result.data));
  }

  if (failed) return <section className="panel panel-wide" style={{ marginTop: "1rem" }}><p className="auth-error" role="alert">The new websites that wait for a look could not be loaded. Refresh to try again.</p></section>;
  if (!value) return null;
  return (
    <section className="panel panel-wide" data-testid="owner-site-looks" style={{ marginTop: "1rem" }}>
      <div className="panel-title"><Eye size={20} aria-hidden="true" /><div><h2>Clients look before their website goes online</h2><p className="subtle">Only for a client's very first website. Later updates never wait.</p></div></div>
      <label className="settings-card assistant-switch"><span>Ask the client to look first</span><input checked={value.askFirst} disabled={busy} onChange={(event) => void save(event.target.checked, value.days)} type="checkbox" /></label>
      <label className="field">Without an answer it goes online after
        <select className="auth-input" disabled={busy || !value.askFirst} onChange={(event) => void save(value.askFirst, Number(event.target.value))} value={value.days}>
          {Array.from({ length: 14 }, (_, index) => index + 1).map((day) => <option key={day} value={day}>{day === 1 ? "1 day" : `${day} days`}</option>)}
        </select>
      </label>
      {error ? <p className="auth-error" role="alert">{error}</p> : null}
      {value.waiting.length === 0 ? <p className="subtle">No website is waiting for a look.</p> : (
        <div className="owner-message-list open-list">
          {value.waiting.map((look) => (
            <article className="owner-message-card" key={look.runId}>
              <div className="owner-message-top"><strong>{look.businessName}</strong><span>{look.state === "changes" ? "asked for changes" : `goes online ${longDay(look.goesOnlineAt)}`}</span></div>
              <div className="client-control-row">
                {look.previewUrl ? <a className="icon-btn" href={look.previewUrl} rel="noopener noreferrer" target="_blank">Look at it</a> : null}
                <button className="icon-btn" disabled={busy || !look.previewUrl} onClick={() => void putOnline(look.runId)} type="button">{look.state === "changes" ? "Put it online without the changes" : "Put it online now"}</button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
