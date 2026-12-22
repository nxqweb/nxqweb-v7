import { Mic, Search } from "lucide-react";
import { maxQuery } from "../../lib/storeSearch";
import { useSpeechToText } from "../../lib/useSpeechToText";

// One box for "say or type what you're looking for". It only reports the words; the page decides what to show (src/lib/storeFilters.ts), so the box can
// move anywhere in a new store design. The talk button appears only where the browser can turn speech into text.
export function StoreSearchBox({ id, query, onQuery, onDone, autoFocus = false }: { id: string; query: string; onQuery: (query: string) => void; onDone?: () => void; autoFocus?: boolean }) {
  const speech = useSpeechToText((text) => onQuery(text.slice(0, maxQuery)));
  return (
    <div className="store-find" role="search">
      <div className="store-filter-search" data-talk={speech.supported ? "true" : undefined}>
        <Search size={18} aria-hidden="true" />
        <input id={id} type="search" aria-label="Search products" autoComplete="off" enterKeyHint="search" maxLength={maxQuery} autoFocus={autoFocus} placeholder={speech.listening ? "Listening..." : "What are you looking for?"} value={query}
          onChange={(event) => onQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.currentTarget.blur(); onDone?.(); } }} />
        {speech.supported ? <button type="button" className="store-talk" aria-label={speech.listening ? "Stop listening" : "Say what you're looking for"} data-listening={speech.listening ? "true" : undefined} onClick={speech.listening ? speech.stop : speech.start}><Mic size={18} /></button> : null}
      </div>
      <p className="store-find-note" role="status">{speech.listening ? "Listening. Say something like \u201ca gift under 30 dollars\u201d." : speech.problem}</p>
    </div>
  );
}
