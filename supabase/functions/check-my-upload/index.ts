import { createClient } from "../_shared/database-client.ts";
import { withTwoStep } from "../_shared/two-step.ts";
import { type CheckClient, checkOneFile, readClaim, virusCheckConfigured } from "../_shared/file-check.ts";
import { publicKey, serverKey } from "../_shared/database-keys.ts";

// Checks a client's own upload right after it arrived, so a clean picture shows within seconds instead of at the next two-minute round.
// Only a shortcut: it uses the same check as scan-client-file, can only be asked about the caller's own waiting file, and never tells more than "live", "caught" or "waiting".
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
    const client = await admin.from("clients").select("id").eq("auth_user_id", user.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (client.error || !client.data?.id) return response({ ok: false, error: "Client account not found." }, 403, origin);

    // Not set up, already being checked, already checked, or to be tried later: the two-minute round takes care of it. Nothing is released here.
    if (!virusCheckConfigured()) return response({ ok: true, state: "waiting" }, 200, origin);
    const claimed = await admin.rpc("claim_client_file_check", { worker_name: "check-my-upload", target_file_id: clientFileId, target_client_id: client.data.id });
    const scan = claimed.error ? null : readClaim(claimed.data);
    if (!scan) return response({ ok: true, state: "waiting" }, 200, origin);
    const outcome = await checkOneFile(admin as unknown as CheckClient, scan);
    return response({ ok: true, state: outcome.state }, 200, origin);
  } catch (error) {
    console.error("check-my-upload", error instanceof Error ? error.message : "failed");
    return response({ ok: true, state: "waiting" }, 200, origin); // the file stays closed and is checked in the next round
  }
});
