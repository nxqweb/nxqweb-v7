import { useState } from "react";
import { UploadCloud } from "lucide-react";
import { supabase } from "../lib/supabaseClient";
import { cleanPhoto } from "../lib/photoPrivacy";
import { checkUpload } from "../lib/storePhotoUpload";
import { authorizeStorageUpload, cancelStorageUpload, completeStorageUpload } from "../lib/storageUploadAuthorization";
import { uploadDeniedFromError } from "../lib/uploadDenied";

// Send the team a logo, a photo or a document. It sits on the Files page, right above the list the new file shows up in.
export function ClientFileUpload({ onUploaded }: { onUploaded: () => Promise<void> | void }) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isUploadingFile, setIsUploadingFile] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [pickerRound, setPickerRound] = useState(0);

  async function uploadClientFile() {
    setUploadStatus(null);

    if (!supabase) {
      setUploadStatus({ tone: "error", text: "File uploads are temporarily unavailable. Please try again later." });
      return;
    }
    if (!selectedFile) {
      setUploadStatus({ tone: "error", text: "Choose a file before uploading." });
      return;
    }

    const allowedFileTypes = new Set([
      "application/pdf", "image/jpeg", "image/png", "image/webp", "text/plain", "text/csv",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ]);
    if (!allowedFileTypes.has(selectedFile.type)) {
      setUploadStatus({ tone: "error", text: "Supported files: PDF, JPG, PNG, WebP, TXT, CSV, DOCX, and XLSX." });
      return;
    }
    if (selectedFile.size < 1 || selectedFile.size > 25 * 1024 * 1024) {
      setUploadStatus({ tone: "error", text: "Files must be between 1 byte and 25 MB." });
      return;
    }

    setIsUploadingFile(true);
    try {
      const session = await supabase.auth.getSession();
      const client = (await supabase.from("clients").select("id").eq("auth_user_id", session.data.session?.user.id ?? "").maybeSingle()).data as { id: string } | null;
      if (!client) {
        setUploadStatus({ tone: "error", text: "Your account could not be checked, so nothing was uploaded. Please try again." });
        return;
      }
      const file = await cleanPhoto(selectedFile); // a photo leaves this device without its hidden place, phone and date
      const safeFileName = file.name.replace(/[^a-zA-Z0-9._-]/g, "-");
      const filePath = `${client.id}/${Date.now()}-${safeFileName}`;
      let uploadTicketId: string | null = null;
      try {
        uploadTicketId = await authorizeStorageUpload(supabase, "client-files", filePath, file);
      } catch (caught) {
        setUploadStatus({ tone: "error", text: uploadDeniedFromError(caught) ?? "The file upload is not available under the current account limits or billing state." });
        return;
      }
      const uploadResult = await supabase.storage
        .from("client-files")
        .upload(filePath, file, {
          cacheControl: "3600",
          upsert: false,
          contentType: file.type || undefined,
        });

      if (uploadResult.error) {
        await cancelStorageUpload(supabase, uploadTicketId);
        setUploadStatus({ tone: "error", text: "The file could not be uploaded. No file record was created." });
        return;
      }

      try {
        await completeStorageUpload(supabase, uploadTicketId);
      } catch {
        await supabase.storage.from("client-files").remove([filePath]);
        await cancelStorageUpload(supabase, uploadTicketId);
        setUploadStatus({ tone: "error", text: "The file upload could not be finalized. The temporary upload was removed." });
        return;
      }

      const fileRecordResult = await supabase.rpc("current_client_register_uploaded_file", {
        target_storage_path: filePath,
        target_file_name: file.name,
        target_file_type: file.type,
        target_file_size: file.size,
      });

      if (fileRecordResult.error) {
        const cleanupResult = await supabase.storage.from("client-files").remove([filePath]);
        await cancelStorageUpload(supabase, uploadTicketId);
        if (cleanupResult.error) {
          setUploadStatus({ tone: "error", text: "The file could not be registered and automatic cleanup could not be verified. It remains inaccessible while support reviews it." });
          return;
        }
        setUploadStatus({ tone: "error", text: "The file could not be registered. The uploaded copy was removed, so no client file was added." });
        return;
      }

      const fileId = (fileRecordResult.data as { file?: { id?: unknown } } | null)?.file?.id;
      if (typeof fileId === "string") void checkUpload(supabase, fileId); // asks for the safety check now instead of at the next round

      setSelectedFile(null);
      setUploadStatus({ tone: "success", text: "File uploaded. It gets a safety check first; nobody can open it before that." });
      setPickerRound((round) => round + 1); // empties the file box, so the same file is not sent twice by accident
      await onUploaded();
    } catch {
      setUploadStatus({ tone: "error", text: "The file upload could not be completed. No client-facing file access was granted." });
    } finally {
      setIsUploadingFile(false);
    }
  }

  return (
    <section className="panel panel-wide" data-testid="file-upload">
      <div className="panel-title"><UploadCloud size={20} /><h2>Upload files</h2></div>
      <p className="subtle">A logo, photos, a price list, text for your website. PDF, JPG, PNG, WebP, TXT, CSV, DOCX or XLSX, up to 25 MB.</p>
      <div className="upload-box">
        <input aria-label="Choose a file to upload" className="auth-input" key={pickerRound} onChange={(event) => setSelectedFile(event.target.files?.[0] || null)} type="file" />
        <button className="wide-btn" disabled={isUploadingFile || !selectedFile} onClick={() => void uploadClientFile()} type="button">{isUploadingFile ? "Uploading file..." : "Upload file"}</button>
      </div>
      {uploadStatus ? <div className={`notice-card ${uploadStatus.tone}`} role={uploadStatus.tone === "error" ? "alert" : "status"}>{uploadStatus.text}</div> : null}
    </section>
  );
}
