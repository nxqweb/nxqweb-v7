// The ONE switch for the "My places" stock page. It is OFF (null). Migration 307 is applied on staging, but the page also carries the setup forms that need migration 310,
// so it stays off until 310 is applied and read back and the owner approves showing the page. Then replace null with:
//   supabase ? createLocationStockGateway(supabase) : null
// (and import createLocationStockGateway from ./locationStock). Until then nothing calls the database and no link is shown.
import type { LocationStockGateway } from "./locationStock";

export const locationStockGateway: LocationStockGateway | null = null;
