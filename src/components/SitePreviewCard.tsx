import { useCallback, useEffect, useState } from "react";
import { Eye } from "lucide-react";
import { supabase } from "../lib/supabaseClient";
import { longDay } from "../lib/paymentDates";
import { plainError } from "../lib/plainError";
import { tellPortalChanged } from "../lib/portalChanged";
import { roundsLine, siteLookFromRow, type SiteLook } from "../lib/firstLook";

// Client card: look at the first website before it goes online (draft 73). It shows nothing unless a website is really waiting for this client.
export function SitePreviewCard() {
  const [look, setLook] = useState<SiteLook | null>(null);
  const [step, setStep] = useState<"look" | "online" | "changes">("look");
  const [words, setWords] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  const load = useCallback(async () => {
    const result = supabase ? await supabase.rpc("current_client_site_look") : null;
    if (result && !result.error) setLook(siteLookFromRow(result.data));
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function decide(decision: "ok" | "changes") {
    if (!supabase || busy) return;
    if (decision === "changes" && words.trim().length < 5) { setError("Write what you want changed first."); return; }
    setBusy(true); setError("");
    const result = await supabase.rpc("decide_current_client_site_look", { decision_value: decision, words: decision === "changes" ? words.trim() : null });
    setBusy(false);
    if (result.error) { setError(plainError(result.error.message)); return; }
    setStep("look"); setWords("");
    if (decision === "ok") setDone(true); else setLook(siteLookFromRow(result.data));
    tellPortalChanged();
  }
  const open = (next: typeof step) => { setStep(step === next ? "look" : next); setError(""); };

  if (done) return <section className="panel panel-wide" data-testid="site-look"><h2>Your website is on its way online</h2><p role="status">We run the last checks now. This page shows the address once it is live.</p></section>;
  if (!look) return null;
  const visit = look.previewUrl ? <a className={look.state === "waiting" ? "wide-btn" : "icon-btn"} href={look.previewUrl} rel="noopener noreferrer" target="_blank">Look at my website</a> : <p className="subtle">The link to look at it appears here in a few minutes.</p>;
  if (look.state === "changes") return (
    <section className="panel panel-wide" data-testid="site-look">
      <div className="panel-title"><Eye size={20} aria-hidden="true" /><div><h2>We are working on your changes</h2><p className="subtle">Your website stays offline until then. You get a message when the new version is ready to look at.</p></div></div>
      {visit}
    </section>
  );
  return (
    <section className="panel panel-wide" data-testid="site-look">
      <div className="panel-title"><Eye size={20} aria-hidden="true" /><div><h2>Your website is ready to look at</h2><p className="subtle">Only people with the link can find it now. If you do nothing, it goes online by itself on {longDay(look.goesOnlineAt)}.</p></div></div>
      {visit}
      <div className="client-control-row">
        <button aria-expanded={step === "online"} className="icon-btn" disabled={busy || !look.previewUrl} onClick={() => open("online")} type="button">Put it online</button>
        <button aria-expanded={step === "changes"} className="icon-btn" disabled={busy || look.roundsLeft === 0} onClick={() => open("changes")} type="button">I want something changed</button>
      </div>
      <p className="subtle">{roundsLine(look.roundsLeft)}</p>
      {step === "online" ? (
        <div role="group" aria-label="Put it online">
          <p>Everyone can visit your website after this. You can still ask for changes later.</p>
          <button className="wide-btn" disabled={busy} onClick={() => void decide("ok")} type="button">{busy ? "Saving..." : "Yes, put it online"}</button>
        </div>
      ) : null}
      {step === "changes" ? (
        <form onSubmit={(event) => { event.preventDefault(); void decide("changes"); }}>
          <label className="field">What should be different? Put everything in one message.
            <textarea className="auth-input" disabled={busy} maxLength={4000} onChange={(event) => { setWords(event.target.value); setError(""); }} rows={5} value={words} />
          </label>
          <button className="wide-btn" disabled={busy} type="submit">{busy ? "Sending..." : "Send my changes"}</button>
        </form>
      ) : null}
      {error ? <p className="auth-error" role="alert">{error}</p> : null}
    </section>
  );
}
