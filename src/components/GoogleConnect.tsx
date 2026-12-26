import { useCallback, useEffect, useRef, useState } from "react";
import { ExternalLink, Link2, RefreshCcw, Unlink } from "lucide-react";
import { answerReason, autopilotConsent, autopilotConsentVersion, connectConsent, connectConsentVersion, connectFacts, isGoogleSignIn, readCompare, readLocations, readStatus, reasonText, thirdPartyNoticeUrl, type Compare, type GoogleField, type GoogleProfileApi, type GoogleReturn, type GoogleStatus, type LocationChoice } from "../lib/googleProfile";

const when = (iso: string) => { const date = new Date(iso); return Number.isNaN(date.getTime()) ? "" : date.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); };

// Connect a Google Business Profile, look at the differences, and send the ones the client ticks. savedCount goes up each time the details above are saved.
export function GoogleConnect({ api, returned, savedCount }: { api: GoogleProfileApi; returned: GoogleReturn | null; savedCount: number }) {
  const [status, setStatus] = useState<GoogleStatus | null>(null);
  const [places, setPlaces] = useState<LocationChoice[] | null>(null);
  const [compare, setCompare] = useState<Compare | null>(null);
  const [ticked, setTicked] = useState<GoogleField[]>([]);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState("load");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const finished = useRef(false); // Google's answer is used once, even if this card is drawn again

  // One place that asks and turns every problem into plain words. Returns null when it did not work.
  const ask = useCallback(async (body: Record<string, unknown>): Promise<unknown> => {
    let answer: unknown;
    try { answer = await api(body); } catch { answer = null; }
    const reason = answerReason(answer);
    if (reason) { setError(reasonText(reason)); return null; }
    return answer;
  }, [api]);
  const look = useCallback(async () => {
    setTicked([]); setCompare(null);
    const answer = await ask({ action: "compare" });
    if (answer) setCompare(readCompare(answer));
  }, [ask]);
  const refresh = useCallback(async () => {
    const answer = await ask({ action: "status" });
    if (!answer) return;
    const next = readStatus(answer);
    setStatus(next); setPlaces(null); setCompare(null);
    if (!next.connected || next.needsReconnect) return;
    if (next.locationChosen) { await look(); return; }
    const found = await ask({ action: "locations" });
    if (found) setPlaces(readLocations(found));
  }, [ask, look]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      if (returned && !finished.current) { finished.current = true; await ask({ action: "finish", code: returned.code, state: returned.state }); }
      // After the details above were saved: autopilot sends what it may, then everything is compared again.
      if (savedCount > 0) await ask({ action: "keep_in_step" });
      if (alive) { await refresh(); setBusy(""); }
    })();
    return () => { alive = false; };
  }, [ask, refresh, returned, savedCount]);

  async function act(name: string, work: () => Promise<void>) {
    if (busy) return;
    setBusy(name); setError(""); setNotice("");
    await work();
    setBusy("");
  }
  const connect = () => act("connect", async () => {
    const answer = await ask({ action: "start", consent_version: connectConsentVersion });
    const url = answer && typeof answer === "object" ? (answer as { url?: unknown }).url : "";
    if (isGoogleSignIn(url)) window.location.assign(url); else if (answer) setError(reasonText("broken"));
  });
  const choose = (id: string) => act("choose", async () => { if (await ask({ action: "choose", location_id: id })) await refresh(); });
  const send = () => act("send", async () => {
    const rows = compare?.rows.filter((row) => ticked.includes(row.field)) ?? [];
    const sent = await ask({ action: "send", marks: Object.fromEntries(rows.map((row) => [row.field, row.mark])) });
    await refresh();
    if (sent) setNotice("Sent. Google may take a while to show it.");
  });
  const autopilot = (on: boolean) => act("autopilot", async () => { if (await ask({ action: "autopilot", on, ...(on ? { consent_version: autopilotConsentVersion } : {}) })) await refresh(); });
  const disconnect = () => act("disconnect", async () => {
    if (!window.confirm("Disconnect Google? Your Google profile stays as it is. We just stop reading and changing it.")) return;
    const answer = await ask({ action: "disconnect" });
    if (!answer) return;
    setAgreed(false); await refresh();
    setNotice((answer as { at_google?: unknown }).at_google === true ? "Google is disconnected." : "We deleted our access. Google did not confirm, so please also remove it at myaccount.google.com/connections.");
  });

  const open = Boolean(status?.connected && !status.needsReconnect);
  const different = compare?.rows.filter((row) => row.state === "different") ?? [];
  return (
    <section className="panel panel-wide" data-testid="google-connect">
      <div className="panel-title"><Link2 size={20} aria-hidden /><div><h2>Connect Google</h2><p className="subtle">See if Google shows the same details, and send yours with one button.</p></div></div>
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      {notice ? <div className="auth-success" role="status">{notice}</div> : null}
      {busy === "load" ? <p className="subtle" role="status">Checking...</p> : null}

      {status && !open ? <div data-testid="google-connect-form">
        <ul className="rewards-steps">{connectFacts.map((fact) => <li key={fact}>{fact}</li>)}</ul>
        <label className="google-check"><input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} /> <span>{connectConsent}</span></label>
        <p className="subtle">Read first: <a href={thirdPartyNoticeUrl} target="_blank" rel="noopener noreferrer">Google's page about working with a third party</a>.</p>
        <button className="wide-btn" type="button" disabled={!agreed || Boolean(busy)} onClick={() => void connect()}>{busy === "connect" ? "Opening Google..." : status.needsReconnect ? "Connect Google again" : "Connect Google"}</button>
      </div> : null}

      {open && places ? <div data-testid="google-places">
        <h3>Which business is this?</h3>
        {places.length === 0 ? <p className="subtle">This Google account has no business profile. Make one free at business.google.com, or connect the account that owns it.</p> : null}
        <div className="google-buttons">{places.map((place) => <button className="icon-btn" type="button" key={place.id} disabled={Boolean(busy)} onClick={() => void choose(place.id)}>{place.label}</button>)}</div>
      </div> : null}

      {open && compare ? <div data-testid="google-compare">
        <h3>{compare.title || "Your Google profile"}</h3>
        {!compare.sameName ? <p className="subtle">The name on Google is not the same as the name you saved here. We never change a name. If Google has it wrong, fix it on Google.</p> : null}
        {compare.googleChanged ? <p className="subtle" role="status">{reasonText("google_changed")}</p> : null}
        {compare.waiting ? <p className="subtle" role="status">Google is still checking an earlier change.</p> : null}
        {different.length === 0 ? <p role="status">Google shows the same details as here.</p> : null}
        <ul className="google-compare">{compare.rows.filter((row) => row.state !== "nothing_to_send").map((row) => (
          <li key={row.field}>
            {row.state === "different"
              ? <label className="google-check"><input type="checkbox" checked={ticked.includes(row.field)} disabled={Boolean(busy) || compare.googleChanged} onChange={(event) => setTicked((now) => (event.target.checked ? [...now, row.field] : now.filter((field) => field !== row.field)))} /> <strong>{row.label}</strong></label>
              : <span><strong>{row.label}</strong> <span className="subtle">Same on Google</span></span>}
            {row.state === "different" ? <dl><div><dt>On Google now</dt><dd>{row.google || "Nothing"}</dd></div><div><dt>Yours</dt><dd>{row.ours}</dd></div></dl> : null}
          </li>
        ))}</ul>
        <div className="google-buttons">
          {different.length ? <button className="wide-btn" type="button" disabled={Boolean(busy) || ticked.length === 0} onClick={() => void send()}>{busy === "send" ? "Sending..." : "Send ticked details to Google"}</button> : null}
          <button className="icon-btn" type="button" disabled={Boolean(busy)} onClick={() => void act("look", look)}><RefreshCcw size={16} aria-hidden /> Check again</button>
          {compare.mapsUrl ? <a className="icon-btn" href={compare.mapsUrl} target="_blank" rel="noopener noreferrer"><ExternalLink size={16} aria-hidden /> See it on Google</a> : null}
        </div>
        {compare.reviewUrl ? <p className="subtle">Your Google review link: <a href={compare.reviewUrl} target="_blank" rel="noopener noreferrer">open it</a>, then save it on the <a href="/client/reviews">Get reviews</a> page.</p> : null}
        <label className="google-check"><input type="checkbox" checked={status?.autopilot === true} disabled={Boolean(busy)} onChange={(event) => void autopilot(event.target.checked)} /> <span><strong>Autopilot.</strong> {autopilotConsent}</span></label>
      </div> : null}

      {status && status.log.length > 0 ? <details><summary>What happened</summary><ul className="rewards-steps">{status.log.map((line) => <li key={line.key}>{line.text} <span className="subtle">{when(line.at)}</span></li>)}</ul></details> : null}
      {status?.connected ? <button className="icon-btn" type="button" disabled={Boolean(busy)} onClick={() => void disconnect()}><Unlink size={16} aria-hidden /> Disconnect Google</button> : null}
    </section>
  );
}
