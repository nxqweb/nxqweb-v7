// Asks the database what the signed-in client has, for the portal tabs. Only reads. list_my_products (migration 312) is the list; it also knows products the owner added on top
// of the main plan. If it cannot answer, the last known tabs stay.
import { ownerBookingGateway } from "./bookingConfig";
import { businessFactsApi } from "./businessFactsConfig";
import { formGuardOn } from "./formGuard";
import { ownerMembershipGateway } from "./membershipConfig";
import { readMyProducts } from "./myProductsRead";
import { forgetHas, readKnownHas, rememberHas } from "./portalStoreTab";
import { hasUntilKnown, whatClientHas, type PortalHas, type PortalSwitch } from "./portalTabs";
import { receptionistGateway, summaryGateway } from "./receptionistConfig";
import { screenAttentionGateway } from "./screenAttentionMapConfig";
import { siteDesignerOn } from "./siteDesignerConfig";
import { siteAssistantGateway } from "./siteAssistantConfig";
import { supabase } from "./supabaseClient";
import { teamApi } from "./teamConfig";

export const switchesOn: Record<PortalSwitch, boolean> = {
  designer: siteDesignerOn,
  assistant: Boolean(siteAssistantGateway),
  attention: Boolean(screenAttentionGateway),
  google: Boolean(businessFactsApi),
  bookingLive: Boolean(ownerBookingGateway),
  membersLive: Boolean(ownerMembershipGateway),
  receptionistLive: Boolean(receptionistGateway),
  summaryLive: Boolean(summaryGateway),
  team: Boolean(teamApi),
  formGuard: formGuardOn,
};

const freshFor = 5 * 60_000; // ask again after five minutes, and on every visit to the portal home

async function hasLiveWebsite(): Promise<boolean> {
  if (!supabase) return false;
  const health = await supabase.rpc("current_client_operational_health");
  return !health.error && typeof (health.data as { production_url?: unknown } | null)?.production_url === "string";
}

async function hasReceptionist(): Promise<boolean> {
  if (!receptionistGateway) return false;
  try { return (await receptionistGateway.load()).settings.ownerAllowed; } catch { return false; }
}

export async function readPortalHas(path: string): Promise<PortalHas> {
  if (!supabase) return hasUntilKnown;
  const session = await supabase.auth.getSession();
  const user = session.data.session?.user.id;
  if (!user) { forgetHas(); return hasUntilKnown; }
  const kept = readKnownHas();
  const known = kept?.user === user ? kept : null;
  if (known && path !== "/client" && Date.now() - known.at < freshFor) return known.has;
  const [products, receptionist] = await Promise.all([readMyProducts(), hasReceptionist()]);
  let has = whatClientHas(products, { liveWebsite: false, receptionist });
  if (has && !has.website) has = { ...has, website: await hasLiveWebsite() };
  if (!has) return known?.has ?? hasUntilKnown;
  rememberHas(user, has);
  return has;
}
