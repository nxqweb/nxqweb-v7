import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight, CircleHelp, MessageSquareText, Search } from "lucide-react";
import { faq, type FaqEntry } from "../lib/assistantFaq";
import { helpFor, helpSteps, searchHelp, stepParts } from "../lib/helpGuides";
import { openHelpWindow } from "../lib/helpWindow";
import { readPortalHas, switchesOn } from "../lib/portalHas";
import { readKnownHas } from "../lib/portalStoreTab";
import { hasUntilKnown, tabsFor, type PortalHas } from "../lib/portalTabs";
import { supabase } from "../lib/supabaseClient";
import "../styles/help-page.css";

const idInAddress = () => { try { return decodeURIComponent(window.location.hash.slice(1)); } catch { return ""; } };

function Step({ step }: { step: string }) {
  return <li>{stepParts(step).map((part, index) => (part.kind === "link" ? <a href={part.href} key={index}>{part.text}</a> : part.kind === "label" ? <strong key={index}>{part.text}</strong> : part.text))}</li>;
}

function Answer({ entry, open, onToggle }: { entry: FaqEntry; open: boolean; onToggle: (open: boolean) => void }) {
  const steps = helpSteps[entry.id];
  return (
    <details className="help-answer" id={entry.id} open={open} onToggle={(event) => onToggle(event.currentTarget.open)}>
      <summary><span>{entry.title}</span></summary>
      <div className="help-answer-body">
        <p>{entry.answer}</p>
        {steps ? <ol>{steps.map((step) => <Step key={step} step={step} />)}</ol> : null}
        <div className="client-control-row">
          {entry.link ? <a className="icon-btn" href={entry.link.href}>{entry.link.label} <ArrowRight aria-hidden="true" size={16} /></a> : null}
          {entry.needsTeam ? <button className="icon-btn" onClick={() => openHelpWindow({ person: true })} type="button"><MessageSquareText aria-hidden="true" size={16} /> Message a person</button> : null}
        </div>
      </div>
    </details>
  );
}

// Every prepared answer in one place, by topic, with the steps for the jobs people do most. Reads which products the client has and nothing else; it changes nothing.
export function ClientHelp() {
  const [has, setHas] = useState<PortalHas>(() => readKnownHas()?.has ?? hasUntilKnown);
  const [typed, setTyped] = useState("");
  const [open, setOpen] = useState<string[]>(() => [idInAddress()].filter(Boolean));

  useEffect(() => {
    void supabase?.auth.getSession().then((result) => { if (!result.data.session) window.location.replace("/portal/login"); });
    let live = true;
    void readPortalHas("/client/help").then((next) => { if (live) setHas(next); }, () => undefined);
    return () => { live = false; };
  }, []);

  const groups = useMemo(() => helpFor(faq, tabsFor(has, switchesOn)), [has]);
  const found = useMemo(() => searchHelp(groups, typed), [groups, typed]);
  const searching = typed.trim().length >= 2;
  const toggle = useCallback((id: string, on: boolean) => setOpen((now) => (on === now.includes(id) ? now : on ? [...now, id] : now.filter((one) => one !== id))), []);

  // An address like /client/help#domain opens that answer and puts the keyboard on it, also when the answers of a store or a booking page come in a moment later.
  const [target, setTarget] = useState(idInAddress);
  useEffect(() => {
    const changed = () => { const id = idInAddress(); if (id) setTyped(""); setTarget(id); };
    window.addEventListener("hashchange", changed);
    return () => window.removeEventListener("hashchange", changed);
  }, []);
  useEffect(() => {
    const spot = target ? document.getElementById(target) : null;
    if (!spot) return;
    if (spot instanceof HTMLDetailsElement) toggle(target, true);
    spot.scrollIntoView({ block: "start" });
    (spot.querySelector<HTMLElement>("summary") ?? spot).focus({ preventScroll: true });
    setTarget("");
  }, [target, groups, toggle]);

  const answer = (entry: FaqEntry) => <Answer entry={entry} key={entry.id} onToggle={(on) => toggle(entry.id, on)} open={open.includes(entry.id)} />;

  return (
    <main className="nxq-page">
      <section className="portal-shell help-page">
        <div className="panel-title"><CircleHelp size={22} /><div><h1>Help</h1><p className="subtle">Short answers, and the steps for the things people do most.</p></div></div>

        <section aria-label="Search the help" className="panel panel-wide">
          <form onSubmit={(event) => { event.preventDefault(); if (found[0]) toggle(found[0].id, true); }} role="search">
            <label className="help-search" htmlFor="help-search"><Search aria-hidden="true" size={20} /><span className="sr-only">Search the help</span>
              <input autoComplete="off" className="auth-input" id="help-search" maxLength={80} onChange={(event) => setTyped(event.target.value)} placeholder="What do you want to do?" type="search" value={typed} /></label>
          </form>
          <p className="subtle" role="status">{searching ? (found.length ? `${found.length} ${found.length === 1 ? "answer" : "answers"}` : "Nothing fits. Try a simpler word, or ask a person.") : ""}</p>
          {searching ? null : <nav aria-label="Topics" className="help-topics">{groups.map(({ topic }) => <a className="icon-btn" href={`#topic-${topic.id}`} key={topic.id}>{topic.title}</a>)}</nav>}
          {searching ? <div className="help-list">{found.map(answer)}</div> : null}
        </section>

        {searching ? null : groups.map(({ topic, entries }) => (
          <section aria-labelledby={`topic-${topic.id}`} className="panel panel-wide" key={topic.id}>
            <h2 id={`topic-${topic.id}`} tabIndex={-1}>{topic.title}</h2>
            <p className="subtle">{topic.hint}</p>
            <div className="help-list">{entries.map(answer)}</div>
          </section>
        ))}

        <section className="panel panel-wide">
          <h2>Not what you were looking for?</h2>
          <p className="subtle">Write to the Terium team. A person reads it and answers in your messages.</p>
          <button className="wide-btn" onClick={() => openHelpWindow({ person: true, text: searching && !found.length ? typed.trim() : "" })} type="button"><MessageSquareText aria-hidden="true" size={17} /> Message a person</button>
        </section>
      </section>
    </main>
  );
}
