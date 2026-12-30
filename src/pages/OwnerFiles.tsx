import { plainError } from "../lib/plainError";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Download,
  ExternalLink,
  FileText,
  RefreshCcw,
  Rocket,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";
import { formatDateTimeShort as formatDateTime } from "../lib/format";
import { OwnerCaughtFiles } from "../components/OwnerCaughtFiles";
import { everyRow } from "../lib/everyRow";

type ClientRow = { id: string; business_name: string };
type ClientFileRow = {
  id: string;
  client_id: string;
  bucket_id: string;
  storage_path: string;
  file_name: string;
  file_type: string | null;
  file_size: number | null;
  status: string;
  uploaded_at: string;
  expires_at: string | null;
};
type FileScanRow = {
  client_file_id: string;
  status: string;
  quarantine_status: string;
  last_error: string | null;
  scanned_at: string | null;
};

function formatFileSize(bytes: number | null) {
  if (!bytes || bytes <= 0) return "Size unavailable";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
function isReleased(scan: FileScanRow | undefined) {
  return scan?.status === "clean" && scan.quarantine_status === "released";
}

export function OwnerFiles() {
  const [clients, setClients] = useState<ClientRow[]>([]);
  const [files, setFiles] = useState<ClientFileRow[]>([]);
  const [scans, setScans] = useState<FileScanRow[]>([]);
  const [selectedClientId, setSelectedClientId] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [openingFileId, setOpeningFileId] = useState<string | null>(null);
  const [downloadingFileId, setDownloadingFileId] = useState<string | null>(null);
  const [deletingFileId, setDeletingFileId] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [caughtListWorks, setCaughtListWorks] = useState(false);

  async function loadFiles() {
    setIsLoading(true);
    setErrorMessage("");
    if (!isSupabaseConfigured || !supabase) {
      setErrorMessage("Supabase is not configured yet.");
      setIsLoading(false);
      return;
    }

    const [clientResult, fileResult, scanResult] = await Promise.all([
      everyRow((from, to) => supabase!.from("clients").select("id, business_name").order("business_name").order("id").range(from, to)),
      supabase.from("client_files")
        .select("id, client_id, bucket_id, storage_path, file_name, file_type, file_size, status, uploaded_at, expires_at")
        .order("uploaded_at", { ascending: false }),
      supabase.from("client_file_security_scans")
        .select("client_file_id, status, quarantine_status, last_error, scanned_at"),
    ]);

    if (clientResult.error || fileResult.error || scanResult.error) {
      setErrorMessage(plainError(clientResult.error?.message) || plainError(fileResult.error?.message) || plainError(scanResult.error?.message) || "Unable to load client files.");
      setIsLoading(false);
      return;
    }
    setClients((clientResult.data || []) as ClientRow[]);
    setFiles((fileResult.data || []) as ClientFileRow[]);
    setScans((scanResult.data || []) as FileScanRow[]);
    setIsLoading(false);
  }

  useEffect(() => { void loadFiles(); }, []);

  const clientNameById = useMemo(() => new Map(clients.map((client) => [client.id, client.business_name])), [clients]);
  const scanByFileId = useMemo(() => new Map(scans.map((scan) => [scan.client_file_id, scan])), [scans]);
  const visibleFiles = files.filter((file) => file.status !== "deleted" && (!selectedClientId || file.client_id === selectedClientId)
    && !(caughtListWorks && scanByFileId.get(file.id)?.quarantine_status === "quarantined")); // caught files have their own list above

  async function createSecureUrl(file: ClientFileRow, download = false) {
    if (!supabase) return null;
    const scan = scanByFileId.get(file.id);
    if (!isReleased(scan)) {
      setErrorMessage(`${file.file_name} has not passed the safety check, so it cannot be opened.`);
      return null;
    }
    const result = await supabase.functions.invoke("secure-owner-file-access", {
      body: { client_file_id: file.id, download },
    });
    if (result.error) {
      setErrorMessage(plainError(result.error.message) || "Unable to create a secure file link.");
      return null;
    }
    const data = result.data as { ok?: boolean; signed_url?: string; error?: string } | null;
    if (!data?.ok || !data.signed_url) {
      setErrorMessage(data?.error || "Unable to create a secure file link.");
      return null;
    }
    return data.signed_url;
  }

  async function openFile(file: ClientFileRow) {
    setOpeningFileId(file.id); setErrorMessage(""); setActionMessage("");
    const signedUrl = await createSecureUrl(file); setOpeningFileId(null);
    if (signedUrl) window.open(signedUrl, "_blank", "noopener,noreferrer");
  }
  async function downloadFile(file: ClientFileRow) {
    setDownloadingFileId(file.id); setErrorMessage(""); setActionMessage("");
    const signedUrl = await createSecureUrl(file, true); setDownloadingFileId(null);
    if (!signedUrl) return;
    const link = document.createElement("a"); link.href = signedUrl; link.download = file.file_name; link.rel = "noopener noreferrer";
    document.body.appendChild(link); link.click(); link.remove();
    setActionMessage(`Secure download started for ${file.file_name}.`);
  }
  // A file that did not pass the check cannot be touched from here at all (the storage rules refuse it), so the server removes it.
  async function removeLockedFile(file: ClientFileRow) {
    if (!supabase || !window.confirm(`Permanently delete “${file.file_name}”?\n\nIt has not passed the safety check and nobody can open it. This cannot be undone.`)) return;
    setDeletingFileId(file.id); setErrorMessage(""); setActionMessage("");
    const result = await supabase.functions.invoke("remove-locked-file", { body: { client_file_id: file.id } });
    setDeletingFileId(null);
    if (result.error || (result.data as { ok?: boolean } | null)?.ok !== true) { setErrorMessage("The file could not be deleted just now; it may be in the middle of its check. It is still locked. Please try again in a few minutes."); return; }
    setFiles((current) => current.filter((item) => item.id !== file.id));
    setActionMessage(`${file.file_name} was permanently deleted.`);
  }
  async function deleteFile(file: ClientFileRow) {
    if (!supabase) return;
    if (!isReleased(scanByFileId.get(file.id))) { await removeLockedFile(file); return; }
    const clientName = clientNameById.get(file.client_id) || "this client";
    if (!window.confirm(`Permanently delete “${file.file_name}” from ${clientName}?\n\nThis removes the private Storage object and its file record. This cannot be undone.`)) return;
    setDeletingFileId(file.id); setErrorMessage(""); setActionMessage("");
    const storageResult = await supabase.storage.from(file.bucket_id || "client-files").remove([file.storage_path]);
    if (storageResult.error) { setDeletingFileId(null); setErrorMessage(`File was not deleted: ${plainError(storageResult.error.message)}`); return; }
    const metadataResult = await supabase.rpc("owner_finalize_client_file_delete", { target_file_id: file.id });
    if (metadataResult.error) {
      setDeletingFileId(null);
      setErrorMessage(`The private file was removed, but its record still needs cleanup: ${plainError(metadataResult.error.message)}. Press Delete again to retry safely.`);
      return;
    }
    setFiles((current) => current.filter((item) => item.id !== file.id));
    setScans((current) => current.filter((scan) => scan.client_file_id !== file.id));
    setDeletingFileId(null); setActionMessage(`${file.file_name} was permanently deleted.`);
  }

  return (
    <main className="nxq-page"><section className="portal-shell">
      <div className="panel-title panel-title-row"><div className="panel-title"><FileText size={22}/><div><h1>Client files</h1><p className="subtle">Every file gets a safety check first. Until it passes, nobody can open it, not even you.</p></div></div>
        <div className="client-control-row"><a className="icon-btn" href="/owner"><ArrowLeft size={16}/>Owner portal</a><a className="icon-btn" href="/owner/deployments"><Rocket size={16}/>Deployments</a><a className="icon-btn" href="/owner/preview-requests"><ShieldCheck size={16}/>Preview requests</a><button className="icon-btn" onClick={() => void loadFiles()} type="button"><RefreshCcw size={16}/>Refresh</button></div>
      </div>
      {errorMessage ? <div className="auth-error" role="alert">{errorMessage}</div> : null}
      {actionMessage ? <div className="auth-success">{actionMessage}</div> : null}
      <OwnerCaughtFiles onLoaded={setCaughtListWorks} onChange={() => void loadFiles()} />
      <section className="panel"><div className="message-filter-row"><select aria-label="Show one client" className="message-filter-select" value={selectedClientId} onChange={(event) => { setSelectedClientId(event.target.value); setErrorMessage(""); setActionMessage(""); }}><option value="">All clients</option>{clients.map((client) => <option key={client.id} value={client.id}>{client.business_name}</option>)}</select></div>
        {isLoading ? <div className="empty-state">Loading client files...</div> : null}
        {!isLoading && visibleFiles.length === 0 ? <div className="empty-state">No uploaded client files found.</div> : null}
        <div aria-label="Files" className="owner-message-list" role="region" tabIndex={0}>{visibleFiles.map((file) => {
          const scan = scanByFileId.get(file.id); const released = isReleased(scan);
          const isBusy = openingFileId === file.id || downloadingFileId === file.id || deletingFileId === file.id;
          return <article className="owner-message-card" key={file.id}><div className="owner-message-top"><strong>{file.file_name}</strong><span>{formatDateTime(file.uploaded_at)}</span></div>
            <p>{clientNameById.get(file.client_id) || "Unknown client"}</p>
            <small>{file.file_type || "Unknown file type"} · {formatFileSize(file.file_size)} · {file.status}</small>
            <p className="subtle">{released ? <><ShieldCheck size={14}/> Passed the safety check{scan?.scanned_at ? ` on ${formatDateTime(scan.scanned_at)}` : ""}</> : <><ShieldAlert size={14}/> {scan?.quarantine_status === "quarantined" ? "Caught by the safety check. Locked for everyone." : "Still being checked. Locked for everyone until it passes."}</>}</p>
            {scan?.last_error ? <p className="subtle">The last try got no answer. It is tried again by itself.</p> : null}
            <div className="client-control-row" style={{ marginTop: "0.85rem" }}>
              {released ? <><button className="icon-btn" type="button" disabled={isBusy} onClick={() => void openFile(file)}><ExternalLink size={16}/>{openingFileId === file.id ? "Opening..." : "Open"}</button>
              <button className="icon-btn" type="button" disabled={isBusy} onClick={() => void downloadFile(file)}><Download size={16}/>{downloadingFileId === file.id ? "Preparing..." : "Download"}</button></> : null}
              <button className="icon-btn danger-btn" type="button" disabled={isBusy} onClick={() => void deleteFile(file)}><Trash2 size={16}/>{deletingFileId === file.id ? "Deleting..." : "Delete"}</button>
            </div>
          </article>;
        })}</div>
      </section>
    </section></main>
  );
}
