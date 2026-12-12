// The ONE switch for the logo and background card in the client portal. It is wired only after draft migration 15 has been APPLIED to the database (see docs/BUSINESS_SITE_BRAND_PLAN.md).
// To hide the card everywhere again, set the gateway back to null (nothing else changes). Without Supabase settings in the build it stays null, so nothing calls the database.
import type { SiteBrandGateway } from "./siteBrand";
import { createSiteBrandGateway } from "./siteBrandSupabaseGateway";
import { supabase } from "./supabaseClient";

export const siteBrandGateway: SiteBrandGateway | null = supabase ? createSiteBrandGateway(supabase) : null;

// A short-lived link to look at the client's OWN saved picture (the file is private). The path was already checked to be inside the client's own folder.
export async function brandPreviewUrl(storagePath: string): Promise<string | null> {
  if (!supabase) return null;
  const signed = await supabase.storage.from("client-files").createSignedUrl(storagePath, 3600);
  return signed.error || !signed.data?.signedUrl ? null : signed.data.signedUrl;
}
