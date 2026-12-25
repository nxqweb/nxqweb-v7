import { useCallback, useEffect, useState } from "react";
import { houseCheckLines, readLiveVersion, type HouseSite, type LiveVersion } from "../lib/houseSite";
import { plainError } from "../lib/plainError";
import { shieldTime } from "../lib/shieldGateway";
import { supabase } from "../lib/supabaseClient";

/** The company's own website, watched like a client's but never counted as one. Hidden until its database update (draft 57) is on. */
export function OwnerHouseSite() {
  const [site, setSite] = useState<HouseSite | null>(null);
  const [version, setVersion] = useState<LiveVersion | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const here = window.location.origin;

  const load = useCallback(async () => {
    if (!supabase) return;
    const result = await supabase.rpc("owner_house_site_overview");
    if (result.error) { if (result.error.code !== "PGRST202") setError("Your own website could not be loaded right now."); return; }
    setSite(result.data as HouseSite);
    try { setVersion(readLiveVersion(await (await fetch("/version.json", { cache: "no-store" })).text())); } catch { setVersion(null); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function watch() {
    if (!supabase || !version) return;
    setBusy(true); setError(""); setMessage("");
    const result = await supabase.rpc("owner_watch_house_site", { site_url: here, source_repository: version.repository, source_branch: version.branch, live_commit: version.commit });
    if (result.error) setError(plainError(result.error.message));
    else { setMessage(String((result.data as { message?: string } | null)?.message || "Done.")); await load(); }
    setBusy(false);
  }

  if (!site && !error) return null;
  const lines = houseCheckLines(site?.checks ?? []);
  const moved = Boolean(site?.watching && site.url !== here);
  return (
    <section className="panel panel-wide" data-testid="owner-house-site">
      <div className="panel-title"><h2>Your own website</h2></div>
      <p className="subtle">Watched like a client's site, for free. It is not counted as a client, never billed, and the website builder can't touch it.</p>
      {error ? <div className="notice-card error" role="alert">{error}</div> : null}
      {message ? <div className="notice-card success" role="status">{message}</div> : null}
      {site?.watching ? (
        <>
          <p>Watching <strong>{site.url}</strong></p>
          {lines.length === 0 ? <p className="subtle">No results yet. The first ones show up within about an hour.</p> : (
            <ul>{lines.map((line) => <li key={line.type}><strong>{line.ok ? "OK" : "Needs a look"}:</strong> {line.text} <span className="subtle">({shieldTime(line.at)})</span></li>)}</ul>
          )}
          {site.open_problems ? <p><a href="/owner/exceptions">{site.open_problems} open {site.open_problems === 1 ? "problem" : "problems"}</a></p> : null}
          <p className="subtle">{site.saved_versions ? `${site.saved_versions} saved ${site.saved_versions === 1 ? "version" : "versions"}${site.last_saved_at ? `, newest ${shieldTime(site.last_saved_at)}` : ""}. ` : "No saved version yet. "}A saved version remembers which code was live. It does not hold client accounts, orders or messages.</p>
        </>
      ) : null}
      {site && (!site.watching || moved) ? (
        <>
          <button className="wide-btn" type="button" disabled={busy || !version} onClick={() => void watch()}>{busy ? "Saving..." : moved ? `Watch ${here} instead` : `Start watching ${here}`}</button>
          {version ? null : <p className="subtle">This copy of the site does not say which version it is. It works after the next site publish.</p>}
        </>
      ) : null}
    </section>
  );
}
