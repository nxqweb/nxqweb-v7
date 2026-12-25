import { useEffect, useRef, useState, type FormEvent } from "react";
import { Check, Copy, Search } from "lucide-react";
import { domainIdeas, findDomains, type FinderResult } from "../lib/domainFinder";

const firstShown = 12;

/** Company name in, unused .com and .net names out ("available", not "free": a client could read that as no cost). It only looks: nothing is bought, held or sent to Terium. */
export function DomainNameFinder() {
  const [name, setName] = useState("");
  const [extra, setExtra] = useState("");
  const [results, setResults] = useState<FinderResult[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [copied, setCopied] = useState("");
  const [showAll, setShowAll] = useState(false);
  const running = useRef<AbortController | null>(null);

  useEffect(() => () => running.current?.abort(), []);

  async function find(event: FormEvent) {
    event.preventDefault();
    setCopied("");
    setShowAll(false);
    if (!domainIdeas(name).length) {
      setResults(null);
      setProblem("Type your business name with regular letters or numbers. A .com can't hold other characters.");
      return;
    }
    running.current?.abort();
    const controller = new AbortController();
    running.current = controller;
    setBusy(true);
    setProblem("");
    const found = await findDomains(name, extra, controller.signal);
    if (controller.signal.aborted) return;
    setBusy(false);
    if (found.every((item) => item.state === "unknown")) {
      setResults(null);
      setProblem("The name check didn't answer. Wait a minute and try again.");
      return;
    }
    setResults(found);
  }

  async function copy(domain: string) {
    try {
      await navigator.clipboard.writeText(domain);
      setCopied(domain);
    } catch {
      setProblem(`Copying didn't work here. The name is ${domain}.`);
    }
  }

  const free = results?.filter((item) => item.state === "free") || [];
  const taken = results?.filter((item) => item.state === "taken").length || 0;
  const unknown = results?.filter((item) => item.state === "unknown").length || 0;

  return (
    <section className="panel domain-finder" data-testid="domain-finder">
      <div className="panel-title"><Search size={21} /><div><h2>Find a domain name</h2><p className="subtle">Type your business name and see which .com and .net names nobody has yet.</p></div></div>
      <form className="domain-finder-form" onSubmit={(event) => void find(event)}>
        <label className="domain-field" htmlFor="domain-finder-name"><span>Business name</span><input id="domain-finder-name" maxLength={80} required value={name} onChange={(event) => setName(event.target.value)} /></label>
        <label className="domain-field" htmlFor="domain-finder-extra"><span>Town or what you do (optional)</span><input id="domain-finder-extra" maxLength={40} value={extra} onChange={(event) => setExtra(event.target.value)} /></label>
        <button className="wide-btn" type="submit" disabled={busy}>{busy ? "Checking names..." : "Find names"}</button>
      </form>
      {problem ? <div className="auth-error" role="alert">{problem}</div> : null}
      {results ? (
        <>
          <p role="status">{free.length ? `${free.length} ${free.length === 1 ? "name is" : "names are"} available. ${taken} already taken.` : "All of these are taken. Add your town or what you do and try again."}{unknown ? ` ${unknown} could not be checked.` : ""}</p>
          {free.length ? (
            <ul className="domain-finder-list">
              {(showAll ? free : free.slice(0, firstShown)).map((item) => (
                <li key={item.domain}>
                  <strong>{item.domain}</strong>
                  <button className="icon-btn" type="button" aria-label={`Copy ${item.domain}`} onClick={() => void copy(item.domain)}>{copied === item.domain ? <><Check size={15} /> Copied</> : <><Copy size={15} /> Copy</>}</button>
                </li>
              ))}
            </ul>
          ) : null}
          {free.length > firstShown && !showAll ? <button className="icon-btn" type="button" onClick={() => setShowAll(true)}>Show {free.length - firstShown} more</button> : null}
          <p className="subtle">Nothing is bought or held for you yet, and a name can be gone tomorrow. A domain usually has a yearly price, and some names cost more than usual. An available name can still be another company's trademark, so look it up before you use it.</p>
        </>
      ) : null}
    </section>
  );
}
