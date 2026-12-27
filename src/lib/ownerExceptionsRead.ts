import { plainError } from "./plainError";
import { REPEATED_ESCALATIONS, sortExceptions, type ExceptionItem, type SortedExceptions } from "./ownerExceptions";
import { supabase } from "./supabaseClient";

type Center = { healthy_clients: number; auto_retrying: number; exceptions: ExceptionItem[] | null; generated_at: string };
type Incident = Omit<ExceptionItem, "source" | "type">;
type EscalationRow = Incident & { escalation_type: string; clients?: { business_name?: string | null } | { business_name?: string | null }[] | null };
export type OwnerExceptions = SortedExceptions & { healthyClients: number; autoRetrying: number };

// failed: "" when everything could be read. Without the main list there is nothing to show (data null); without one of the others the number would be too low, so it says so.
export async function readOwnerExceptions(): Promise<{ data: OwnerExceptions | null; failed: string }> {
  if (!supabase) return { data: null, failed: "Supabase is not configured." };
  const [center, runtime, escalations, tests] = await Promise.all([
    supabase.rpc("owner_exception_center"),
    supabase.rpc("owner_runtime_dispatch_incidents"),
    supabase
      .from("automation_escalations")
      .select("id, client_id, project_id, escalation_type, severity, status, title, summary, created_at, clients(business_name)")
      .in("status", ["open", "acknowledged"])
      .not("escalation_type", "in", `(${REPEATED_ESCALATIONS.join(",")})`)
      .order("created_at", { ascending: false })
      .limit(500),
    supabase.from("clients").select("id").eq("qa_only", true).limit(1000),
  ]);
  if (center.error) return { data: null, failed: `Exception center failed to load: ${plainError(center.error.message)}` };
  const base = center.data as Center;
  const incidents = ((runtime.data as { incidents?: Incident[] } | null)?.incidents ?? []).map((row): ExceptionItem => ({ ...row, source: "runtime", type: "internal_edge_dispatch_network_unreachable" }));
  const rows = ((escalations.data ?? []) as unknown as EscalationRow[]).map(({ clients, escalation_type, ...row }): ExceptionItem => ({
    ...row, source: "escalation", type: escalation_type, business_name: (Array.isArray(clients) ? clients[0] : clients)?.business_name,
  }));
  // A test client that can't be told apart counts as a real one: too many is safer than too few.
  const sorted = sortExceptions([...(base.exceptions ?? []), ...incidents, ...rows], new Set(((tests.data ?? []) as { id: string }[]).map((row) => row.id)));
  const failed = runtime.error ? `Runtime dispatch health failed to load: ${plainError(runtime.error.message)}` : escalations.error ? `Escalations failed to load: ${plainError(escalations.error.message)}` : "";
  return { data: { ...sorted, healthyClients: base.healthy_clients, autoRetrying: base.auto_retrying }, failed };
}
