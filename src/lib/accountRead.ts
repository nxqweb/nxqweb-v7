// Reads everything the Account page shows, for the signed-in client only. Read only. Each part that cannot be read comes back as null, and the page says so.
import { clientFromRow, paymentLines, websiteAddress, type AccountClient, type AccountPlanKeys, type PaymentLine } from "./accountView";
import { readUsage, type UsageLine } from "./accountUsage";
import type { MyProducts } from "./myProducts";
import { readMyProducts } from "./myProductsRead";
import { readPortalHas } from "./portalHas";
import type { PortalHas } from "./portalTabs";
import { supabase } from "./supabaseClient";

export type Account = {
  client: AccountClient; signInEmail: string; teriumId: string;
  plan: AccountPlanKeys | null; planRead: boolean; products: MyProducts; has: PortalHas;
  usage: { lines: UsageLine[]; unread: string[] }; payments: PaymentLine[] | null;
  website: { host: string; href: string } | null; websiteRead: boolean;
};
export type AccountResult = { state: "ready"; account: Account } | { state: "signed_out" } | { state: "failed" };

export async function readAccount(): Promise<AccountResult> {
  if (!supabase) return { state: "failed" };
  try {
    const session = (await supabase.auth.getSession()).data.session;
    if (!session) return { state: "signed_out" };
    const row = await supabase.from("clients")
      .select("business_name, contact_name, contact_email, contact_phone, client_code, created_at, billing_status, billing_due_at, monthly_price, paused_at, cancelled_at, product_family_id, product_tier_id")
      .eq("auth_user_id", session.user.id).maybeSingle();
    if (row.error || !row.data) return { state: "failed" };
    const { product_family_id: familyId, product_tier_id: tierId } = row.data;
    const [family, tier, products, has, health, domains, history] = await Promise.all([
      familyId ? supabase.from("product_families").select("slug").eq("id", familyId).maybeSingle() : null,
      tierId ? supabase.from("product_family_tiers").select("tier_key, name").eq("id", tierId).maybeSingle() : null,
      readMyProducts(),
      readPortalHas("/client/account"),
      supabase.rpc("current_client_operational_health"),
      supabase.rpc("current_client_domain_page", { target_limit: 50, target_cursor_requested_at: null, target_cursor_id: null }),
      supabase.rpc("current_client_value_history"),
    ]);
    const healthData = (health.error ? null : health.data) as { production_url?: unknown; nxq_id?: unknown } | null;
    const db = supabase;
    return { state: "ready", account: {
      client: clientFromRow(row.data), signInEmail: session.user.email ?? "", teriumId: typeof healthData?.nxq_id === "string" ? healthData.nxq_id : "",
      plan: tier?.data && family?.data ? { family: String(family.data.slug), tier: String(tier.data.tier_key), tierName: String(tier.data.name) } : null,
      planRead: !family?.error && !tier?.error,
      products, has, usage: await readUsage({ rpc: (fn, args) => db.rpc(fn, args) }, has),
      payments: history.error ? null : paymentLines(history.data),
      website: websiteAddress(domains.error ? null : domains.data, healthData?.production_url), websiteRead: !health.error && !domains.error,
    } };
  } catch { return { state: "failed" }; }
}
