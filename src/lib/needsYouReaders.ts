// Read-only counts for the portal "Needs you" list. Each one calls a function the client's own pages already use (leads, customer requests, orders) and only COUNTS what comes back.
// Any failure, an older database, or a client without that product answers null, which keeps that line off the list. Nothing here changes data.
import type { SupabaseClient } from "@supabase/supabase-js";

const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const rowsOf = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value : []).map(record);

// current_client_leads_page answers { rows, has_more }. We ask for the "new" view only, so every row counts.
export function countNewLeads(data: unknown): number {
  return rowsOf(record(data).rows).filter((row) => row.status === "new").length;
}
// list_my_commerce_customer_requests answers an array of requests.
export function countNewCustomerRequests(data: unknown): number {
  return rowsOf(data).filter((row) => row.status === "new").length;
}
// get_my_commerce_orders answers { orders, summary }. A real order that is not paid and not cancelled is waiting for the owner to confirm the payment.
export function countUnpaidOrders(data: unknown): number {
  return rowsOf(record(data).orders).filter((row) => row.is_test !== true && row.payment_status !== "paid" && row.fulfillment_status !== "cancelled").length;
}

export type NeedsYouCounts = { newLeads: number | null; newCustomerRequests: number | null; unpaidOrders: number | null };

async function count(read: () => PromiseLike<{ data: unknown; error: unknown }>, parse: (data: unknown) => number): Promise<number | null> {
  try {
    const result = await read();
    return result.error ? null : parse(result.data);
  } catch {
    return null;
  }
}

export async function readNeedsYouCounts(client: SupabaseClient): Promise<NeedsYouCounts> {
  const [newLeads, newCustomerRequests, unpaidOrders] = await Promise.all([
    count(() => client.rpc("current_client_leads_page", { target_view: "new", page_limit: 100, page_offset: 0 }), countNewLeads),
    count(() => client.rpc("list_my_commerce_customer_requests"), countNewCustomerRequests),
    count(() => client.rpc("get_my_commerce_orders"), countUnpaidOrders),
  ]);
  return { newLeads, newCustomerRequests, unpaidOrders };
}
