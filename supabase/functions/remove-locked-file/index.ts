import { createClient } from "../_shared/database-client.ts";
import { withTwoStep } from "../_shared/two-step.ts";
import { publicKey, serverKey } from "../_shared/database-keys.ts";

// The owner's "Remove it for good" for a locked file: one that was caught, or one that never got through the check. It deletes and it answers yes or no.
// It never reads the file, never hands out a link, and refuses a file that passed the check (those have their own Delete).
function requestOrigin(req: Request) {
  const value = (req.headers.get("origin") || "").trim();
  if (!value) return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.origin === value ? value : "";
  } catch {
    return "";
  }
}

function cors(origin: string) {
  return {
    "Access-Control-Allow-Origin": origin || "https://invalid.nxq.local",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Cache-Control": "no-store",
    "Content-Type": "application/json",
    "Vary": "Origin",
  };
}

function response(body: unknown, status = 200, origin = "") {
  return new Response(JSON.stringify(body), { status, headers: cors(origin) });
}

function requiredSecret(name: string) {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new Error(`Missing protected secret: ${name}`);
  return value;
}

Deno.serve(async (req) => {
  const origin = requestOrigin(req);
  if (req.method === "OPTIONS") return new Response(null, { status: origin ? 204 : 403, headers: cors(origin) });
  if (req.method !== "POST") return response({ ok: false, error: "POST required." }, 405, origin);

  try {
    const supabaseUrl = requiredSecret("SUPABASE_URL");
    const anonKey = publicKey();
    const serviceRole = serverKey();
    const authorization = req.headers.get("Authorization")?.trim() || "";
    if (!authorization.toLowerCase().startsWith("bearer ")) {
      return response({ ok: false, error: "Authentication required." }, 401, origin);
    }

    const caller = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false },
    });
    const userResult = await withTwoStep(req, caller.auth.getUser());
    const user = userResult.data.user;
    if (userResult.error || !user) return response({ ok: false, error: "Authentication required." }, 401, origin);

    const payload = await req.json().catch(() => ({})) as { client_file_id?: unknown };
    const clientFileId = typeof payload.client_file_id === "string" ? payload.client_file_id.trim() : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(clientFileId)) {
      return response({ ok: false, error: "A valid client file id is required." }, 400, origin);
    }
    const admin = createClient(supabaseUrl, serviceRole, { auth: { persistSession: false } });
    const owner = await admin.from("owner_users").select("id").eq("auth_user_id", user.id).maybeSingle();
    if (owner.error || !owner.data?.id) return response({ ok: false, error: "Owner access required." }, 403, origin);

    const file = await admin.from("client_files").select("id,client_id,bucket_id,storage_path").eq("id", clientFileId).maybeSingle();
    const scan = await admin.from("client_file_security_scans").select("status,quarantine_status,updated_at,findings").eq("client_file_id", clientFileId).maybeSingle();
    if (file.error || scan.error || !file.data || !scan.data) return response({ ok: false, error: "File not found." }, 404, origin);
    if (scan.data.quarantine_status === "released") return response({ ok: false, error: "This file is not locked." }, 409, origin);
    if (scan.data.status === "scanning" && Date.now() - new Date(String(scan.data.updated_at)).getTime() < 10 * 60_000) {
      return response({ ok: false, error: "This file is being checked right now. Try again in a few minutes." }, 409, origin);
    }

    // The stored copy, and the original in case it could not be taken away when the file was caught.
    const folder = `${String(file.data.client_id)}/`;
    const original = (scan.data.findings as Record<string, unknown> | null)?.original_path;
    const paths = [...new Set([file.data.storage_path, original].map((path) => String(path || "")))].filter((path) => path.startsWith(folder) && !path.includes(".."));
    if (scan.data.quarantine_status !== "deleted" && paths.length) {
      const removed = await admin.storage.from(String(file.data.bucket_id || "client-files")).remove(paths);
      if (removed.error) return response({ ok: false, error: "The file could not be removed. It is still locked." }, 502, origin);
    }
    const finished = await admin.rpc("finish_locked_file_removal", { target_file_id: clientFileId, owner_auth_user_id: user.id });
    if (finished.error) {
      console.error("remove-locked-file", finished.error.message);
      return response({ ok: false, error: "The file could not be removed. It is still locked." }, 500, origin);
    }
    return response({ ok: true, removed: true }, 200, origin);
  } catch (error) {
    console.error("remove-locked-file", error instanceof Error ? error.message : "failed");
    return response({ ok: false, error: "The file could not be removed. It is still locked." }, 500, origin);
  }
});
