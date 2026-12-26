import { useEffect, useState } from "react";
import { ArrowLeft, DatabaseBackup } from "lucide-react";
import { DataDeletionCard } from "../components/DataDeletionCard";
import { TwoStepCard } from "../components/TwoStepCard";
import { backupLine, type BackupHeartbeat } from "../lib/backupStatus";
import { supabase } from "../lib/supabaseClient";

// The owner's own protection: the second login step, and whether last night's backup worked (read from the backup worker's own note, no file names or data).
export function OwnerSecurity() {
  const [backup, setBackup] = useState<BackupHeartbeat | null | undefined>(undefined);
  useEffect(() => {
    void supabase?.from("automation_worker_heartbeats").select("status,last_success_at,last_error,metadata").eq("worker_key", "run-nightly-backup").maybeSingle()
      .then((found) => setBackup(found.error ? undefined : (found.data as BackupHeartbeat | null)));
  }, []);
  const line = backupLine(backup, new Date());
  return (
    <main className="nxq-page"><section className="portal-shell">
      <div className="panel-title panel-title-row"><div><h1>Security</h1><p className="subtle">Your login, your backups and deleting client data.</p></div><a className="icon-btn" href="/owner"><ArrowLeft size={16} /> Back to owner home</a></div>
      <div className="owner-detail-grid">
        <TwoStepCard why="Your login opens every client's website and details, so a stolen password must not be enough. You type a code from an app after your password." />
        <section className="panel panel-wide" data-testid="backup-status">
          <div className="panel-title"><DatabaseBackup size={20} /><div><h2>Nightly backup</h2><p className="subtle">A locked copy of the database and all uploaded files, kept outside Supabase.</p></div></div>
          <div className={line.tone === "bad" ? "auth-error" : line.tone === "good" ? "auth-success" : "empty-state"} role="status">{line.text}</div>
        </section>
        <DataDeletionCard />
      </div>
    </section></main>
  );
}
