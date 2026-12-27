import { useCallback, useEffect, useState } from "react";
import { PhoneCall } from "lucide-react";
import { phoneSetupDay, phoneSetupResult } from "../../lib/receptionistPhoneSetup";
import { supabase } from "../../lib/supabaseClient";

// Owner card on /owner/receptionist: one press creates everything we need at the phone company. It buys no number and places no call.
export function OwnerPhoneSetup() {
  const [day, setDay] = useState(""); const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(async () => {
    const row = supabase ? await supabase.from("receptionist_global_settings").select("phone_setup").maybeSingle() : null;
    if (row && !row.error) setDay(phoneSetupDay((row.data as { phone_setup?: unknown } | null)?.phone_setup));
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function press() {
    if (!supabase || busy) return;
    setBusy(true); setResult(null);
    const answer = await supabase.functions.invoke("receptionist-call-webhook", { body: {}, headers: { "x-terium-action": "prepare" } });
    setResult(phoneSetupResult(answer.error ? null : answer.data)); setBusy(false);
    if (!answer.error) await load();
  }
  return (
    <section className="panel panel-wide" aria-labelledby="orx-phone-side" data-testid="owner-phone-setup">
      <div className="panel-title"><PhoneCall aria-hidden="true" size={20} /><div><h2 id="orx-phone-side">Phone side</h2><p className="subtle">{day ? `Set up on ${day}. Press again after you changed a key.` : "Put both keys in first, then press once. It buys no number and places no call."}</p></div></div>
      <button className="wide-btn" disabled={busy} onClick={() => void press()} type="button">{busy ? "Setting up..." : day ? "Set it up again" : "Set up the phone side"}</button>
      {result ? <p className={result.ok ? "auth-success" : "auth-error"} role={result.ok ? "status" : "alert"}>{result.text}</p> : null}
    </section>
  );
}
