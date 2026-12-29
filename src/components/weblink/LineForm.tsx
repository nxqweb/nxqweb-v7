import { useId, useState } from "react";
import { changedFields, fieldValue, formProblem, keepTyped, lineFields, lineRight, type LinkField, type LinkJob, type LinkKind } from "../../lib/webLink";
import type { LinkApi } from "../../lib/webLinkApi";

type Line = { id: string; mine: boolean; bring?: boolean; version: number; note?: string | null; cost?: number | null; name: string };
const costOf = (line: Line | null) => (line?.cost === null || line?.cost === undefined ? "" : String(line.cost));
const things: Record<LinkKind, string> = { material: "material", work: "work", deadline: "date" };

/** Adds or changes one line: a material, some work or a date. Sends only what was changed, and says so when somebody else was faster. */
export function LineForm({ api, job, kind, line, onDone, onClose, onStale }: { api: LinkApi; job: LinkJob; kind: LinkKind; line: Line | null; onDone: (said: string) => Promise<void> | void; onClose: () => void; onStale?: () => Promise<void> }) {
  const id = useId();
  const fields = lineFields(kind, job, line);
  const start = () => Object.fromEntries(fields.map((field) => [field.key, fieldValue(field, line as Record<string, unknown> | null)]));
  const [form, setForm] = useState<Record<string, string>>(start);
  const [note, setNote] = useState(line?.note ?? "");
  const [cost, setCost] = useState(costOf(line));
  const [base, setBase] = useState(line);
  if (line && base && line.version !== base.version) { // newer news arrived while this form is open
    setBase(line); setForm(keepTyped(fields, { ...base }, { ...line }, form));
    if (note === (base.note ?? "")) setNote(line.note ?? "");
    if (cost === costOf(base)) setCost(costOf(line));
  }
  const [more, setMore] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const right = line ? lineRight(job.seat.side, line) : "all";
  const us = job.companies.find((company) => company.mine)?.name ?? "your company";
  const mayWrite = right !== "none";

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const problem = mayWrite ? formProblem(fields, form) : "";
    if (problem) { setError(problem); return; }
    if (cost.trim() && !(Number(cost) >= 0)) { setError("The cost needs to be a number."); return; }
    setBusy(true); setError("");
    const details = mayWrite ? changedFields(fields, line as Record<string, unknown> | null, form) : {};
    let item = line?.id ?? "";
    if (!line || Object.keys(details).length) {
      const saved = await api.save(kind, job.job.id, line?.id ?? null, line ? { ...details, version: line.version } : details);
      if (!saved.ok) { if (saved.hint === "link_changed" && onStale) { await onStale(); setError("Somebody changed this a moment ago. Their news is in now, and what you typed is still here. Look at it and save again."); } else setError(saved.message); setBusy(false); return; }
      item = saved.value;
    }
    const noteChanged = note.trim() !== (line?.note ?? "") || cost.trim() !== costOf(line);
    if (noteChanged) {
      const kept = await api.saveNote(kind, job.job.id, item, note.trim(), cost.trim());
      if (!kept.ok) { setBusy(false); await onDone(`${form.name || line?.name || "It"} is saved, but your own note is not: ${kept.message}`); return; }
    }
    setBusy(false);
    await onDone(line ? "Saved." : `${form.name} is added.`);
  }
  async function remove() {
    if (!line) return;
    setBusy(true); setError("");
    const gone = await api.remove(kind, job.job.id, line.id);
    setBusy(false);
    if (gone.ok) await onDone(`${line.name} is removed.`); else { setError(gone.message); setAsking(false); }
  }

  const input = (field: LinkField) => {
    const value = form[field.key] ?? "";
    const set = (next: string) => setForm((before) => ({ ...before, [field.key]: next }));
    const known = field.options?.some((option) => option.value === value);
    return (
      <div className="wl-field" key={field.key}>
        <label className="auth-label" htmlFor={`${id}-${field.key}`}>{field.label}</label>
        {field.type === "choice" ? (
          <select aria-describedby={field.hint ? `${id}-${field.key}-hint` : undefined} className="auth-input" id={`${id}-${field.key}`} onChange={(event) => set(event.target.value)} value={value}>
            {known ? null : <option value={value}>As it is now</option>}
            {field.options?.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        ) : (
          <input aria-describedby={field.hint ? `${id}-${field.key}-hint` : undefined} autoComplete="off" className="auth-input" id={`${id}-${field.key}`} inputMode={field.type === "number" ? "decimal" : undefined} maxLength={field.max} onChange={(event) => set(event.target.value)} required={field.must} type={field.type === "date" ? "date" : field.type === "time" ? "datetime-local" : "text"} value={value} />
        )}
        {field.hint ? <small className="subtle" id={`${id}-${field.key}-hint`}>{field.hint}</small> : null}
      </div>
    );
  };
  const hidden = fields.filter((field) => field.more);
  return (
    <form className="wl-form" data-testid={`wl-form-${kind}`} noValidate onSubmit={(event) => void save(event)}>
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      {mayWrite ? <div className="wl-fields">{fields.filter((field) => !field.more).map(input)}</div> : null}
      {hidden.length ? <button aria-expanded={more} className="icon-btn" onClick={() => setMore(!more)} type="button">{more ? "Fewer details" : "More details: the way here, where on site"}</button> : null}
      {more ? <div className="wl-fields">{hidden.map(input)}</div> : null}
      <fieldset className="wl-private">
        <legend>Only for {us}</legend>
        <p className="subtle">Nobody else on the job ever sees this, not even the company running it.</p>
        <div className="wl-fields">
          <div className="wl-field wl-field-wide"><label className="auth-label" htmlFor={`${id}-note`}>Your own note</label><textarea className="auth-input" id={`${id}-note`} maxLength={2000} onChange={(event) => setNote(event.target.value)} rows={2} value={note} /></div>
          <div className="wl-field"><label className="auth-label" htmlFor={`${id}-cost`}>What it costs you</label><input autoComplete="off" className="auth-input" id={`${id}-cost`} inputMode="decimal" onChange={(event) => setCost(event.target.value)} type="text" value={cost} /></div>
        </div>
      </fieldset>
      <div className="client-control-row">
        <button className="wide-btn" disabled={busy} type="submit">{busy ? "Saving..." : line ? "Save" : `Add this ${things[kind]}`}</button>
        <button className="icon-btn" disabled={busy} onClick={onClose} type="button">Close</button>
        {line && right === "all" && !asking ? <button className="icon-btn" disabled={busy} onClick={() => setAsking(true)} type="button">Remove</button> : null}
      </div>
      {asking ? <div className="client-control-row" role="group" aria-label="Remove for everybody?"><span>It goes away for everybody on the job, with all notes at it.</span><button className="icon-btn" disabled={busy} onClick={() => void remove()} type="button">Yes, remove</button><button className="icon-btn" disabled={busy} onClick={() => setAsking(false)} type="button">Keep</button></div> : null}
    </form>
  );
}
