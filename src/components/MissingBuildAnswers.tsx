import { useEffect, useState } from "react";
import { supabase } from "../lib/supabaseClient";
import { loadMyMissingAnswers, missingWords, saveMyMissingAnswers, TYPED_HERE } from "../lib/missingBuildAnswers";

// Shown only to an approved client whose website build is waiting for an answer. Most of the time that is the phone, so it can be typed right here.
export function MissingBuildAnswers() {
  const [missing, setMissing] = useState<string[]>([]);
  const [phone, setPhone] = useState("");
  const [area, setArea] = useState("");
  const [state, setState] = useState<"idle" | "saving" | "done">("idle");
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    if (supabase) void loadMyMissingAnswers(supabase).then((keys) => { if (current) setMissing(keys); }, () => undefined);
    return () => { current = false; };
  }, []);

  async function save() {
    if (!supabase || state === "saving") return;
    if (!phone.trim() && !area.trim()) return setError("Type the missing answer first.");
    setError("");
    setState("saving");
    try {
      const left = await saveMyMissingAnswers(supabase, { phone, area });
      setMissing(left);
      setState(left.length ? "idle" : "done");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "That could not be saved right now. Please try again.");
      setState("idle");
    }
  }

  if (state === "done") return <div className="notice-card success" role="status" data-testid="missing-answers-done"><strong>Thank you, that was the last thing we needed.</strong><p>Your website build carries on now.</p></div>;
  if (missing.length === 0) return null;
  const others = missing.filter((key) => !TYPED_HERE.includes(key));
  return (
    <section className="notice-card warning" aria-label="Your website is waiting for an answer" data-testid="missing-answers">
      <strong>We still need {missingWords(missing)} for your website.</strong>
      <p>We cannot build it without {missing.length === 1 ? "this" : "these"}.</p>
      {missing.includes("contact_phone") ? <label className="auth-label"><span>Business phone</span><input autoComplete="tel" className="auth-input" maxLength={40} onChange={(event) => setPhone(event.target.value)} placeholder="Example: (555) 123-4567" type="tel" value={phone} /></label> : null}
      {missing.includes("service_area") ? <label className="auth-label"><span>Town or area you work in</span><input className="auth-input" maxLength={500} onChange={(event) => setArea(event.target.value)} placeholder="Example: Sacramento, Roseville and Folsom" value={area} /></label> : null}
      {error ? <p role="alert">{error}</p> : null}
      {missing.length > others.length ? <button className="wide-btn" disabled={state === "saving"} onClick={() => void save()} type="button">{state === "saving" ? "Saving..." : "Save and continue"}</button> : null}
      {others.length ? <p>Please send us {missingWords(others)} in a message below.</p> : null}
    </section>
  );
}
