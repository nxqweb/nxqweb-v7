import { createClient } from "../_shared/database-client.ts";
import { constantTimeEqual } from "../_shared/constant-time-equal.ts";
import { type CheckClient, type CheckOutcome, checkOneFile, readClaim, removeLeftovers, virusCheckConfigured } from "../_shared/file-check.ts";
import { serverKey } from "../_shared/database-keys.ts";

// Woken every two minutes while files wait. Each file goes through the same check as right after an upload: _shared/file-check.ts.
const headers = { "Content-Type": "application/json" };
const workerName = "scan-client-file";
const STAGING_ENVIRONMENTS = new Set(["staging", "stage", "development", "dev", "test", "qa"]);
const MAX_FILES = 8; // per wake-up; a client who sends 60 pictures at once is done in minutes instead of hours
const STOP_AFTER_MS = 40_000;

function secret(name: string) {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new Error(`Missing protected secret: ${name}`);
  return value;
}

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return response({ ok: false, error: "Method not allowed." }, 405);
  if (!(await constantTimeEqual(req.headers.get("x-nxq-worker-token") || "", secret("NXQ_AUTOMATION_WORKER_TOKEN")))) {
    return response({ ok: false, error: "Unauthorized." }, 401);
  }

  const admin = createClient(secret("SUPABASE_URL"), serverKey(), {
    auth: { persistSession: false },
  });

  if (!virusCheckConfigured()) {
    const runtimeEnvironment = (Deno.env.get("NXQ_RUNTIME_ENVIRONMENT") || "").trim().toLowerCase();
    if (STAGING_ENVIRONMENTS.has(runtimeEnvironment)) {
      return response({
        ok: true,
        mode: "quarantine_only",
        scanner_configured: false,
        processed: 0,
        message: "Malware scanning is unavailable in staging. Pending files remain restricted and are never released.",
      });
    }
    return response({
      ok: false,
      mode: "blocked",
      scanner_configured: false,
      error: "Malware scanner adapter is required outside staging. No file was claimed or released.",
    }, 503);
  }

  // Asked first on purpose: when the database side of this check is not there yet, nothing is claimed and every file stays closed.
  const client = admin as unknown as CheckClient;
  const leftovers = await removeLeftovers(client);
  if (!leftovers.ok) return response({ ok: false, error: "The file check is not ready: its database part is missing. No file was claimed or released." }, 503);

  const started = Date.now();
  const files: CheckOutcome[] = [];
  while (files.length < MAX_FILES && Date.now() - started < STOP_AFTER_MS) {
    const claim = await admin.rpc("claim_next_client_file_security_scan", { worker_name: workerName });
    if (claim.error) return response({ ok: false, error: claim.error.message, files }, 500);
    let scan;
    try {
      scan = readClaim(claim.data);
    } catch (error) {
      return response({ ok: false, error: error instanceof Error ? error.message : "Invalid file scan claim.", files }, 500);
    }
    if (!scan) break;
    const outcome = await checkOneFile(client, scan);
    files.push(outcome);
    if (!outcome.ok) break; // the virus check is probably not answering: do not burn a try of every waiting file
  }
  const failed = files.filter((file) => !file.ok).length;
  return response({ ok: failed === 0, processed: files.length, failed, leftovers_removed: leftovers.removed, files }, failed ? 500 : 200);
});
