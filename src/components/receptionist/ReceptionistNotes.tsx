import { useCallback, useEffect, useState } from "react";
import type { ReceptionistGateway } from "../../lib/receptionist";
import { findNotes, NOTE_MAX, type ClientNote } from "../../lib/receptionistTab";
import { SavingWords } from "./SavingWords";
import { useSaving } from "./useSaving";

export function ReceptionistNotes({ gateway, retentionDays }: { gateway: ReceptionistGateway; retentionDays: number }) {
  const [notes, setNotes] = useState<ClientNote[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [search, setSearch] = useState("");
  const [body, setBody] = useState("");
  const [editing, setEditing] = useState<ClientNote | null>(null);
  const [removing, setRemoving] = useState("");
  const { busy, notice, error, run } = useSaving();
  const read = useCallback(async () => { try { setNotes(await gateway.notes()); setState("ready"); } catch { setState("error"); } }, [gateway]);
  useEffect(() => { void read(); }, [read]);

  const change = async (work: () => Promise<void>, done: string) => { const ok = await run(work, done); if (ok) await read(); return ok; };
  async function save() {
    const words = body.trim();
    if (!words) return;
    if (await change(() => gateway.saveNote({ id: editing?.id ?? null, body: words, pinned: editing?.pinned ?? false }), "Saved.")) { setBody(""); setEditing(null); }
  }
  const shown = findNotes(notes, search);
  return (
    <section className="panel panel-wide" aria-labelledby="receptionist-notes-title">
      <h2 id="receptionist-notes-title">Notes</h2>
      <p className="subtle">Write your own, and find one from every call that left a message. Only you can read these. Notes from calls are deleted after {retentionDays} days unless you pin them.</p>
      <form onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <label className="auth-label" htmlFor="receptionist-note">{editing ? "Change this note" : "New note"}</label>
        <textarea className="auth-input" id="receptionist-note" maxLength={NOTE_MAX} onChange={(event) => setBody(event.target.value)} rows={3} value={body} />
        <div className="receptionist-call-actions">
          <button className="wide-btn" disabled={busy || !body.trim()} type="submit">{busy ? "Saving..." : editing ? "Save the change" : "Save note"}</button>
          {editing ? <button className="icon-btn" onClick={() => { setEditing(null); setBody(""); }} type="button">Cancel</button> : null}
        </div>
      </form>
      <SavingWords error={error} notice={notice} />
      {notes.length > 5 ? <><label className="auth-label" htmlFor="receptionist-note-search">Find a note</label><input className="auth-input" id="receptionist-note-search" onChange={(event) => setSearch(event.target.value)} type="search" value={search} /></> : null}
      {state === "loading" ? <div className="empty-state" role="status">Loading...</div> : null}
      {state === "error" ? <div className="auth-error" role="alert">Your notes could not be loaded right now. <button className="icon-btn" onClick={() => void read()} type="button">Try again</button></div> : null}
      {state === "ready" && shown.length === 0 ? <div className="empty-state">{search ? "No notes match." : "No notes yet."}</div> : null}
      <ul className="assistant-list">
        {shown.map((note) => (
          <li className="settings-card" data-testid="receptionist-note" key={note.id}>
            <p className="receptionist-note-body">{note.body}</p>
            <p className="subtle">{[note.pinned ? "Pinned" : "", note.fromCall ? "From a call" : "", new Date(note.updatedAt).toLocaleDateString([], { dateStyle: "medium" })].filter(Boolean).join(" · ")}</p>
            <div className="receptionist-call-actions">
              <button className="icon-btn" disabled={busy} onClick={() => void change(() => gateway.saveNote({ id: note.id, body: note.body, pinned: !note.pinned }), note.pinned ? "Unpinned." : "Pinned.")} type="button">{note.pinned ? "Unpin" : "Pin"}</button>
              <button className="icon-btn" disabled={busy} onClick={() => { setEditing(note); setBody(note.body); document.getElementById("receptionist-note")?.focus(); }} type="button">Change</button>
              {removing === note.id
                ? <button className="icon-btn danger" disabled={busy} onClick={() => { setRemoving(""); if (editing?.id === note.id) { setEditing(null); setBody(""); } void change(() => gateway.deleteNote(note.id), "Deleted."); }} type="button">Yes, delete it</button>
                : <button className="icon-btn" disabled={busy} onClick={() => setRemoving(note.id)} type="button">Delete</button>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
