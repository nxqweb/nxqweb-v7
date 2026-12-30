import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Download,
  ExternalLink,
  FileText,
  RefreshCcw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { ClientFileUpload } from "../components/ClientFileUpload";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";

type FileRow = {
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
  scan_status: string | null;
  quarantine_status: string | null;
  scan_last_error: string | null;
  scanned_at: string | null;
  findings: Record<string, unknown> | null;
};

const PAGE_SIZE = 50;

function size(bytes: number | null) {
  if (!bytes || bytes <= 0) return "Size unavailable";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ClientFiles() {
  const [files, setFiles] = useState<FileRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [verified, setVerified] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function fetchPage(cursor?: { uploaded_at: string; id: string }) {
    if (!supabase) return { rows: [] as FileRow[], failed: true };

    const result = await supabase.rpc("current_client_file_page", {
      target_limit: PAGE_SIZE,
      target_cursor_uploaded_at: cursor?.uploaded_at ?? null,
      target_cursor_id: cursor?.id ?? null,
    });

    return {
      rows: (result.data || []) as FileRow[],
      failed: Boolean(result.error),
    };
  }

  async function load() {
    setLoading(true);
    setVerified(false);
    setError("");

    if (!isSupabaseConfigured || !supabase) {
      setFiles([]);
      setHasMore(false);
      setError("Client files are temporarily unavailable.");
      setLoading(false);
      return;
    }

    const session = await supabase.auth.getSession();
    if (!session.data.session?.user) {
      window.location.replace("/portal/login");
      return;
    }

    const page = await fetchPage();
    if (page.failed) {
      setFiles([]);
      setHasMore(false);
      setError("Client files could not be loaded right now. No files were changed.");
      setLoading(false);
      return;
    }

    setFiles(page.rows);
    setHasMore(page.rows.length === PAGE_SIZE);
    setVerified(true);
    setLoading(false);
  }

  async function loadOlderFiles() {
    const last = files.at(-1);
    if (!last || loadingMore || busy) return;

    setLoadingMore(true);
    setError("");
    const page = await fetchPage({ uploaded_at: last.uploaded_at, id: last.id });

    if (page.failed) {
      setError("Older files could not be loaded right now. The current verified file list was left unchanged.");
    } else {
      setFiles((current) => [...current, ...page.rows]);
      setHasMore(page.rows.length === PAGE_SIZE);
    }

    setLoadingMore(false);
  }

  useEffect(() => {
    void load();
    // Initial-load effect intentionally runs once; refreshes are explicit user actions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function secureUrl(file: FileRow, download = false) {
    if (!supabase) {
      setError("Secure file access is temporarily unavailable.");
      return null;
    }

    // Keep these explicit checks aligned with the protected file-access contract.
    if (file.scan_status!=="clean" || file.quarantine_status!=="released") {
      setError("This file has not passed the safety check, so it cannot be opened or downloaded.");
      return null;
    }

    const result = await supabase.functions.invoke("secure-client-file-access", {
      body: {client_file_id:file.id, download},
    });

    if (result.error) {
      setError("A secure file link could not be prepared right now. The file remains private and unchanged.");
      return null;
    }

    const data = result.data as { ok?: boolean; signed_url?: string; error?: string } | null;
    if (!data?.ok || !data.signed_url) {
      setError("A secure file link could not be prepared right now. The file remains private and unchanged.");
      return null;
    }

    return data.signed_url;
  }

  async function open(file: FileRow, download = false) {
    if (busy) return;

    setBusy(file.id);
    setError("");
    const url = await secureUrl(file, download);
    setBusy(null);
    if (!url) return;

    if (download) {
      const a = document.createElement("a");
      a.href = url;
      a.download = file.file_name;
      a.rel = "noopener noreferrer";
      document.body.appendChild(a);
      a.click();
      a.remove();
      return;
    }

    window.open(url, "_blank", "noopener,noreferrer");
  }

  return (
    <main className="nxq-page">
      <section className="portal-shell">
        <div className="panel-title panel-title-row">
          <div className="panel-title">
            <FileText size={22} />
            <div>
              <h1>Your files</h1>
              <p className="subtle">
                Only you and Terium can see these. A new file gets a safety check first, and nobody can open it before that.
              </p>
            </div>
          </div>
          <div className="client-control-row">
            <a className="icon-btn" href="/client">
              <ArrowLeft size={16} /> Portal
            </a>
            <button className="icon-btn" disabled={loading || loadingMore || Boolean(busy)} onClick={() => void load()} type="button">
              <RefreshCcw size={16} /> Refresh
            </button>
          </div>
        </div>

        {error ? <div className="auth-error">{error}</div> : null}
        <ClientFileUpload onUploaded={load} />

        {loading ? <div className="empty-state">Loading files...</div> : null}

        {!loading && !verified ? (
          <div className="empty-state">Your file list could not be verified right now. Try again shortly.</div>
        ) : null}

        {!loading && verified && files.length === 0 ? (
          <div className="empty-state">Nothing here yet. What you upload shows up in this list.</div>
        ) : null}

        {!loading && verified && files.length > 0 ? (
          <section className="panel panel-wide">
            <div aria-label="Your files" className="owner-message-list" role="region" tabIndex={0}>
              {files.map((file) => {
                const released = file.scan_status === "clean" && file.quarantine_status === "released";
                const blocked = file.quarantine_status === "quarantined";
                return (
                  <article className="owner-message-card" key={file.id}>
                    <div className="panel-title panel-title-row">
                      <div className="panel-title">
                        {released ? <ShieldCheck size={18} /> : <ShieldAlert size={18} />}
                        <div>
                          <strong>{file.file_name}</strong>
                          <p className="subtle">
                            {file.file_type || "Unknown type"} · {size(file.file_size)} · uploaded{" "}
                            {new Date(file.uploaded_at).toLocaleString()}
                          </p>
                        </div>
                      </div>
                      <span className="status-summary">
                        {released ? "Safe to open" : blocked ? "Blocked" : "Being checked"}
                      </span>
                    </div>

                    {released ? <div className="client-control-row" style={{ marginTop: ".75rem" }}>
                      <button
                        className="icon-btn"
                        disabled={Boolean(busy)}
                        onClick={() => void open(file, false)}
                        type="button"
                      >
                        <ExternalLink size={16} /> {busy === file.id ? "Preparing..." : "Open"}
                      </button>
                      <button
                        className="icon-btn"
                        disabled={Boolean(busy)}
                        onClick={() => void open(file, true)}
                        type="button"
                      >
                        <Download size={16} /> Download
                      </button>
                    </div> : (
                      <p className="subtle" style={{ marginTop: ".65rem" }}>
                        {blocked
                          ? "Our safety check stopped this file, so it is locked and used nowhere. Your notifications say why and what to do."
                          : file.scan_last_error
                            ? "The safety check is taking longer than usual. We keep trying by ourselves; no need to upload it again."
                            : "It can be opened once the safety check is done, most of the time within a minute or two."}
                      </p>
                    )}
                  </article>
                );
              })}
            </div>

            {hasMore ? (
              <button
                className="wide-btn"
                type="button"
                disabled={loadingMore || Boolean(busy)}
                onClick={() => void loadOlderFiles()}
              >
                {loadingMore ? "Loading older files..." : "Load older files"}
              </button>
            ) : null}
          </section>
        ) : null}
      </section>
    </main>
  );
}
