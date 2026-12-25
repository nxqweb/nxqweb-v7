import { useState } from "react";
import { MAX_DETAIL_TEXT, MIN_DETAIL_WORDS, serviceDetailsFromText, serviceDetailsToText } from "../../supabase/functions/_shared/service-pages.mjs";
import { MAX_TOWN_PAGES, wordsVerdicts } from "../../supabase/functions/_shared/town-pages.mjs";
import { pageWordsNote, townsFromText } from "../lib/pageWordsNote";

// One box per town the client serves (Intelligence and up). A town with enough real words of its own gets a page on the website. Kept as one text, like the service boxes (ServiceDetailsFields.tsx).
export function TownDetailsFields({ served, value, onChange }: { served: string; value: string; onChange: (next: string) => void }) {
  const [added, setAdded] = useState<string[]>([]);
  const [typed, setTyped] = useState("");
  const saved = serviceDetailsFromText(value);
  const towns = [...Object.keys(saved), ...added.filter((name) => !Object.keys(saved).some((key) => key.toLowerCase() === name.toLowerCase()))].slice(0, MAX_TOWN_PAGES);
  const verdicts = wordsVerdicts(towns.map((name) => ({ name, text: saved[name] ?? "" })));
  const suggestions = towns.length < MAX_TOWN_PAGES ? townsFromText(served, towns) : [];
  const add = (name: string) => {
    const clean = name.replace(/[=|<>:]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
    if (clean && !towns.some((town) => town.toLowerCase() === clean.toLowerCase())) setAdded((now) => [...now, clean]);
    setTyped("");
  };
  // The name stays on the screen while its box is empty, so clearing a text never makes the box jump away.
  const change = (name: string, words: string) => { if (!added.includes(name)) setAdded((now) => [...now, name]); onChange(serviceDetailsToText({ ...saved, [name]: words })); };
  const remove = (name: string) => { setAdded((now) => now.filter((town) => town !== name)); onChange(serviceDetailsToText(Object.fromEntries(Object.entries(saved).filter(([key]) => key !== name)))); };
  return (
    <div className="service-details" data-testid="town-details">
      <p className="subtle">Pick the towns you really work in and write what is true there: jobs you did, how fast you can come, what people in that town ask for. At least {MIN_DETAIL_WORDS} words, and different for each town, gives it a page of its own. Leave out what you are not sure about. We never fill it in for you.</p>
      {towns.map((name, index) => (
        <div key={name}>
          <div className="town-details-name"><label className="auth-label" htmlFor={`town-detail-${index}`}>{name}</label><button className="icon-btn" type="button" onClick={() => remove(name)} aria-label={`Remove ${name}`}>Remove</button></div>
          <textarea aria-describedby={`town-detail-note-${index}`} id={`town-detail-${index}`} maxLength={MAX_DETAIL_TEXT} onChange={(event) => change(name, event.target.value)} rows={5} placeholder="Example: Many houses here still have the wood shingles from the seventies. We replaced eleven of those roofs last year, and our yard is ten minutes away, so we can look at a leak the same day." value={saved[name] ?? ""} />
          <p className="subtle" id={`town-detail-note-${index}`}>{pageWordsNote(verdicts[index], saved[name] ?? "", "town")}</p>
        </div>
      ))}
      {towns.length < MAX_TOWN_PAGES ? (
        <div className="town-details-add">
          <label className="auth-label" htmlFor="town-detail-new">Add a town</label>
          <div className="client-control-row">
            <input className="auth-input" id="town-detail-new" maxLength={80} onChange={(event) => setTyped(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); add(typed); } }} placeholder="Example: Paradise" value={typed} />
            <button className="icon-btn" disabled={!typed.trim()} onClick={() => add(typed)} type="button">Add</button>
          </div>
          {suggestions.length ? <div className="client-control-row" role="group" aria-label="Towns you typed above">{suggestions.map((name) => <button className="icon-btn" key={name} onClick={() => add(name)} type="button">+ {name}</button>)}</div> : null}
        </div>
      ) : <p className="subtle">That is the most towns that can have a page: {MAX_TOWN_PAGES}.</p>}
    </div>
  );
}
