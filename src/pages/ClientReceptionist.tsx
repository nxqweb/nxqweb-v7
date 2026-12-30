import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Phone } from "lucide-react";
import { readGoogleReturn } from "../lib/calendarConnections";
import { emptyReceptionistState, type ReceptionistGateway, type ReceptionistState } from "../lib/receptionist";
import { ReceptionistCalendar } from "../components/receptionist/ReceptionistCalendar";
import { ReceptionistCalls } from "../components/receptionist/ReceptionistCalls";
import { ReceptionistNotes } from "../components/receptionist/ReceptionistNotes";
import { ReceptionistSettings } from "../components/receptionist/ReceptionistSettings";
import { ReceptionistSetup } from "../components/receptionist/ReceptionistSetup";
import { ReceptionistToday } from "../components/receptionist/ReceptionistToday";

const PARTS = [{ key: "today", label: "Today" }, { key: "calls", label: "Calls" }, { key: "calendar", label: "Calendar" }, { key: "notes", label: "Notes" }, { key: "settings", label: "Usage and settings" }] as const;
type Part = (typeof PARTS)[number]["key"] | "setup";
function partFromAddress(): Part {
  if (readGoogleReturn(window.location.search)) return "calendar"; // back from Google's sign-in page
  const asked = new URLSearchParams(window.location.search).get("part");
  return asked === "setup" ? "setup" : PARTS.find((item) => item.key === asked)?.key ?? "today";
}

// The Receptionist tab: everything about the business's phone assistant in one place. It never places a call.
// Only the Terium owner can allow it and set the minutes; this page can always turn it OFF.
export function ClientReceptionist({ gateway }: { gateway: ReceptionistGateway | null }) {
  const [state, setState] = useState<ReceptionistState>(emptyReceptionistState);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [part, setPart] = useState<Part>(partFromAddress);

  const reload = useCallback(async () => {
    if (!gateway) return true;
    try { setState(await gateway.load()); setLoaded(true); setFailed(false); return true; }
    catch { setFailed(true); return false; }
  }, [gateway]);
  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => { const back = () => setPart(partFromAddress()); window.addEventListener("popstate", back); return () => window.removeEventListener("popstate", back); }, []);
  // Each part has its own address, so the back button and a saved bookmark work.
  function open(next: Part) {
    if (next === part) return;
    const url = new URL(window.location.href);
    if (next === "today") url.searchParams.delete("part"); else url.searchParams.set("part", next);
    window.history.pushState(null, "", url);
    setPart(next); window.scrollTo({ top: 0 });
  }

  const header = (
    <div className="panel-title panel-title-row">
      <div className="panel-title"><Phone size={22} /><div><h1>Receptionist</h1><p className="subtle">Your phone assistant: who called, what they need, and your day.</p></div></div>
      <a className="icon-btn" href="/client"><ArrowLeft size={16} /> Client portal</a>
    </div>
  );
  if (!gateway) {
    return <main className="nxq-page"><section className="portal-shell">{header}<div className="empty-state" role="status">The phone assistant is not switched on for your account yet.</div></section></main>;
  }
  return (
    <main className="nxq-page">
      <section className="portal-shell receptionist-page">
        {header}
        {!loaded && !failed ? <div className="empty-state" role="status">Loading...</div> : null}
        {failed ? (
          <div className="auth-error" role="alert" data-testid="receptionist-load-error">
            {loaded ? "The latest changes could not be loaded, so what you see may be out of date." : "Your receptionist could not be loaded right now. Please try again shortly."}
            <div><button className="icon-btn" onClick={() => { setFailed(false); void reload(); }} type="button">Try again</button></div>
          </div>
        ) : null}
        {loaded ? (
          <>
            <nav aria-label="Receptionist" className="receptionist-parts">
              {PARTS.map(({ key, label }) => (
                <a aria-current={part === key ? "page" : undefined} className="icon-btn" href={key === "today" ? "/client/receptionist" : `/client/receptionist?part=${key}`} key={key}
                  onClick={(event) => { if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return; event.preventDefault(); open(key); }}>{label}</a>
              ))}
            </nav>
            {part === "today" ? <ReceptionistToday gateway={gateway} onChanged={() => void reload()} onOpen={open} state={state} /> : null}
            {part === "calls" ? <ReceptionistCalls gateway={gateway} onChanged={() => void reload()} /> : null}
            {part === "calendar" ? <ReceptionistCalendar gateway={gateway} /> : null}
            {part === "notes" ? <ReceptionistNotes gateway={gateway} retentionDays={state.settings.retentionDays} /> : null}
            {part === "settings" ? <ReceptionistSettings gateway={gateway} onChanged={reload} onSetup={() => open("setup")} state={state} /> : null}
            {part === "setup" ? <ReceptionistSetup gateway={gateway} onChanged={reload} onClose={() => open("today")} state={state} /> : null}
          </>
        ) : null}
      </section>
    </main>
  );
}
