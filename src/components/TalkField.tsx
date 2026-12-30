import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { addSpoken, dictationSupport, problemWords, startDictation, type Dictation } from "../lib/dictation";

// A text box you can also talk into. The browser turns speech into words by itself; we never get the sound.
type Props = { id: string; label: string; hint?: string; value: string; onChange: (next: (current: string) => string) => void; max: number; rows?: number; placeholder?: string; disabled?: boolean };

export function TalkField({ id, label, hint, value, onChange, max, rows = 5, placeholder, disabled = false }: Props) {
  const [listening, setListening] = useState(false);
  const [hearing, setHearing] = useState("");
  const [problem, setProblem] = useState("");
  const [support] = useState(() => dictationSupport(window as never));
  const dictation = useRef<Dictation | null>(null);
  useEffect(() => () => dictation.current?.stop(), []);
  useEffect(() => { if (disabled) dictation.current?.stop(); }, [disabled]);

  function talk() {
    if (listening) { dictation.current?.stop(); return; }
    if (!support.maker) return;
    setProblem(""); setListening(true);
    dictation.current = startDictation(support.maker, {
      onText: (words) => onChange((current) => addSpoken(current, words).slice(0, max)),
      onHearing: setHearing,
      onStop: (why) => { setListening(false); setHearing(""); if (why) setProblem(problemWords[why]); },
    }, { lang: navigator.language, android: /android/i.test(navigator.userAgent) });
  }

  return (
    <div className="talk-field">
      <label className="auth-label" htmlFor={id}><span>{label}</span></label>
      {hint ? <p className="subtle" id={`${id}-hint`}>{hint}</p> : null}
      <textarea aria-describedby={hint ? `${id}-hint` : undefined} className="auth-input" disabled={disabled} id={id} maxLength={max} onChange={(event) => { const next = event.target.value; onChange(() => next); }} placeholder={placeholder} rows={rows} value={value} />
      <div className="talk-field-bar">
        {support.maker ? <button aria-pressed={listening} className={listening ? "icon-btn talk-field-mic is-on" : "icon-btn talk-field-mic"} disabled={disabled} onClick={talk} type="button">{listening ? <><Square aria-hidden size={16} /> Stop</> : <><Mic aria-hidden size={18} /> Talk instead</>}</button> : null}
        <span aria-live="polite" className="talk-field-hearing">{listening ? hearing || "Listening..." : ""}</span>
        {value.length > max * 0.85 ? <span className="subtle">{(max - value.length).toLocaleString("en-US")} characters left</span> : null}
      </div>
      {problem ? <p className="subtle" role="status">{problem}</p> : null}
    </div>
  );
}
