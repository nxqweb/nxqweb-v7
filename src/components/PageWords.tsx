import { useEffect, useRef, useState } from "react";
import { FileText } from "lucide-react";
import { changedWords, type PageWords as Words } from "../lib/ownPageWords";
import { loadPageWords, savePageWords } from "../lib/ownPageWordsCalls";
import { savedNote } from "../lib/pageWordsNote";
import { ServiceDetailsFields } from "./ServiceDetailsFields";
import { TownDetailsFields } from "./TownDetailsFields";

// "Your words for Google" on /client/business/seo: what the client writes about each service and town, also long after the setup. Hidden until the database has it (draft 75) and on plans without these pages.
export function PageWords() {
  const [start, setStart] = useState<Words | null>(null);
  const [services, setServices] = useState("");
  const [towns, setTowns] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const section = useRef<HTMLElement>(null);
  const show = (next: Words) => { setStart(next); setServices(next.serviceText); setTowns(next.townText); };

  useEffect(() => {
    let alive = true;
    void loadPageWords().then((next) => { if (alive && next) show(next); }, () => undefined);
    return () => { alive = false; };
  }, []);
  // A link that leads straight here arrives before the section exists.
  useEffect(() => { if (start && window.location.hash === "#your-words") section.current?.scrollIntoView(); }, [start]);

  if (!start || (!start.hasServices && !start.hasTowns)) return null;
  const changes = [...changedWords("service", start.serviceText, services), ...changedWords("town", start.townText, towns)];
  async function save() {
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    const result = await savePageWords(changes);
    setBusy(false);
    // After a stop halfway the boxes keep what was typed; only the part that is saved counts as saved.
    if (result.now) { if (result.problem) setStart(result.now); else show(result.now); }
    if (result.problem) setError(result.problem); else setNotice(savedNote(result.live, result.updateAt));
  }
  return (
    <section className="panel panel-wide" data-testid="page-words" id="your-words" ref={section}>
      <div className="panel-title"><FileText size={20} aria-hidden /><div><h2>Your words for Google</h2><p className="subtle">Write about one service{start.hasTowns ? " or one town" : ""}, and it gets a page of its own. Your words stay exactly as you type them.</p></div></div>
      {start.hasServices ? <><h3>Your services</h3><ServiceDetailsFields onChange={(next) => { setServices(next); setNotice(""); }} services={start.services} value={services} /></> : null}
      {start.hasTowns ? <><h3>Towns you serve</h3><TownDetailsFields onChange={(next) => { setTowns(next); setNotice(""); }} served="" value={towns} /></> : null}
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      {notice ? <div className="auth-success" role="status">{notice}</div> : null}
      <button className="wide-btn" disabled={busy || changes.length === 0} onClick={() => void save()} type="button">{busy ? "Saving..." : changes.length ? "Save my words" : "Nothing to save yet"}</button>
    </section>
  );
}
