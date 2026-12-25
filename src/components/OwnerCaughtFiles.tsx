import { useCallback, useEffect, useState } from "react";
import { RefreshCcw, ShieldAlert, ShieldCheck, Trash2 } from "lucide-react";
import { extraStep, readCaughtFiles, whatTheClientWasTold, whereItWasGoing, whyCaught, type CaughtFile, type CaughtFiles } from "../lib/caughtFiles";
import { formatDateTimeShort as formatDateTime } from "../lib/format";
import { supabase } from "../lib/supabaseClient";

// Files the safety check caught. There is no Open and no Download here, and there never should be: the server refuses both for everyone, the owner too.
// The only button takes the file away for good. onChange tells the page around it to load its own list again.
export function OwnerCaughtFiles({ onLoaded, onChange }: { onLoaded: (works: boolean) => void; onChange: () => void }) {
  const [files, setFiles] = useState<CaughtFiles | null>(null);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!supabase) return;
    const result = await supabase.rpc("owner_caught_files");
    const read = result.error ? null : readCaughtFiles(result.data);
    setFiles(read);
    onLoaded(read !== null);
  }, [onLoaded]);
  useEffect(() => { void load(); }, [load]);

  async function remove(file: CaughtFile) {
    if (!supabase || busy) return;
    if (!window.confirm(`Remove "${file.fileName}" from ${file.businessName} for good?\n\nThe file is deleted and cannot come back. A note of what was caught and when stays here for 30 days.`)) return;
    setBusy(file.fileId); setError(""); setMessage("");
    const result = await supabase.functions.invoke("remove-locked-file", { body: { client_file_id: file.fileId } });
    setBusy("");
    if (result.error || (result.data as { ok?: boolean } | null)?.ok !== true) { setError("The file could not be removed just now. It is still locked, so nothing can happen. Please try again in a few minutes."); return; }
    setMessage("Removed for good. There is nothing else you need to do.");
    await load();
    onChange();
  }

  async function checkAgain() {
    if (!supabase || busy) return;
    setBusy("again"); setError(""); setMessage("");
    const result = await supabase.rpc("owner_retry_file_checks");
    setBusy("");
    if (result.error) { setError("The check could not be started again. The files stay locked. Please try again in a few minutes."); return; }
    setMessage("The check starts again within two minutes. Files that pass open up by themselves.");
    await load();
  }

  if (!files) return null;
  const locked = files.caught.filter((file) => !file.removed), removed = files.caught.filter((file) => file.removed);
  return (
    <section className="panel" data-testid="caught-files">
      <div className="panel-title">{locked.length ? <ShieldAlert size={20} aria-hidden="true" /> : <ShieldCheck size={20} aria-hidden="true" />}<div><h2>Caught files</h2>
        <p className="subtle">{locked.length ? "These files are locked. Nobody can open or download them, not even you, and they are on no website. Nothing is urgent." : "Nothing is locked right now. When the safety check catches a file, it shows up here and you get a message."}</p></div></div>
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      {message ? <div className="auth-success" role="status">{message}</div> : null}
      {files.notAnswering ? <div className="notice-card" style={{ display: "grid", gap: "0.6rem", justifyItems: "start" }}>
        <strong>{files.notAnswering === 1 ? "One file is" : `${files.notAnswering} files are`} waiting because the virus check does not answer.</strong>
        <p>{files.notAnswering === 1 ? "It stays" : "They stay"} locked until it does. This is mostly an outage or a used-up scan plan, so look at the scan provider's account first.</p>
        <button className="icon-btn" type="button" disabled={Boolean(busy)} onClick={() => void checkAgain()}><RefreshCcw size={16} />{busy === "again" ? "Starting..." : "Check again"}</button>
      </div> : null}
      {locked.length ? <div style={{ display: "grid", gap: "0.75rem", marginTop: "0.75rem" }}>{locked.map((file) => <article className="owner-message-card" style={{ display: "grid", gap: "0.6rem" }} key={file.fileId}>
        <div className="owner-message-top"><strong>{file.fileName}</strong><span>Caught {formatDateTime(file.caughtAt)}</span></div>
        <p>From {file.businessName}, meant as {whereItWasGoing(file)}.</p>
        <p>{whyCaught(file)}</p>
        <p className="subtle">{whatTheClientWasTold(file)}</p>
        {extraStep(file) ? <div className="notice-card">{extraStep(file)}</div> : null}
        <button className="icon-btn danger-btn" type="button" disabled={Boolean(busy)} onClick={() => void remove(file)}><Trash2 size={16} />{busy === file.fileId ? "Removing..." : "Remove it for good"}</button>
      </article>)}</div> : null}
      {removed.length ? <details className="owner-system-tools"><summary>Removed in the last 30 days ({removed.length})</summary>
        <ul>{removed.map((file) => <li key={file.fileId}>{file.fileName} from {file.businessName}, caught {formatDateTime(file.caughtAt)}. {whyCaught(file)}</li>)}</ul></details> : null}
    </section>
  );
}
