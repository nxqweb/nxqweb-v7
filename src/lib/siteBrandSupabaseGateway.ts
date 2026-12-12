// The real connection for the logo and background card (parked patch 15_portal_brand.patch; database draft migration 15). It is NOT used anywhere until draft 15 has been applied
// and the one switch in src/lib/siteBrandConfig.ts is wired. scripts/test-site-brand-ui.mjs and the draft migration's own test check these exact call and argument names against the SQL.
import type { SupabaseClient } from "@supabase/supabase-js";
import { brandFromRow, type SiteBrandGateway } from "./siteBrand";

function check<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

export function createSiteBrandGateway(client: SupabaseClient): SiteBrandGateway {
  return {
    async list() { return brandFromRow(check(await client.rpc("list_my_site_brand"))); },
    async save(kind, fileId) { check(await client.rpc("save_my_site_brand", { target_kind: kind, target_file_id: fileId })); },
    async remove(kind) { check(await client.rpc("remove_my_site_brand", { target_kind: kind })); },
    async saveSettings(input) {
      check(await client.rpc("save_my_site_brand_settings", { target_logo_show_name: input.logoShowName ?? null, target_background_mode: input.backgroundMode ?? null }));
    },
  };
}
