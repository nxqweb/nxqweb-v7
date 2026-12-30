import type { SupabaseClient } from "@supabase/supabase-js";

// The approvals page used to show only the 50 newest requests and look their clients up in the 50 newest clients. An older waiting request fell off the list, and one from an older
// client showed "Unknown client" and could not be approved. Now every waiting request is loaded first, and any client that is not on the loaded page is fetched by id.
const PAGE = 50;
const MAX_WAITING_PAGES = 6;

type Approval = { id: string; client_id: string | null; status: string; created_at: string };

export async function loadApprovals<T extends Approval>(client: SupabaseClient): Promise<T[]> {
  const page = async (status: string | null, after: T | null) => {
    const result = await client.rpc("owner_approval_page", {
      target_limit: PAGE, target_cursor_created_at: after?.created_at ?? null, target_cursor_id: after?.id ?? null, target_status: status,
    });
    if (result.error) throw result.error;
    return (result.data || []) as T[];
  };
  const waiting: T[] = [];
  const recentPromise = page(null, null); recentPromise.catch(() => undefined); // awaited below; a refusal before that is not a separate crash
  for (let index = 0; index < MAX_WAITING_PAGES; index += 1) {
    const next = await page("pending", waiting[waiting.length - 1] ?? null);
    waiting.push(...next);
    if (next.length < PAGE) break;
  }
  const seen = new Set(waiting.map((row) => row.id));
  return [...waiting, ...(await recentPromise).filter((row) => !seen.has(row.id))];
}

export function missingClientIds(rows: { client_id: string | null }[], known: { id: string }[]) {
  const have = new Set(known.map((row) => row.id));
  return [...new Set(rows.map((row) => row.client_id).filter((id): id is string => Boolean(id) && !have.has(id as string)))];
}

const COLUMNS = "id,business_name,contact_name,contact_email,business_type,status,monthly_price,billing_status,billing_provider,billing_overdue_since,billing_frozen_at,notes,qa_only,created_at";
export async function loadClientsById<T>(client: SupabaseClient, ids: string[]): Promise<T[]> {
  if (ids.length === 0) return [];
  const result = await client.from("clients").select(COLUMNS).in("id", ids.slice(0, 300));
  if (result.error) throw result.error;
  return (result.data || []).map((row) => ({ ...row, project_id: null, website_status: null, build_plan: null, unread_message_count: 0 })) as unknown as T[];
}

export function messageSender(senderType: string, clientName: string) {
  if (senderType === "owner") return "You";
  if (senderType === "ai") return "Terium assistant";
  if (senderType === "system") return "Automatic message";
  return clientName;
}
