// The ONE switch for the "My places" stock page. It is OFF (null) because migration 307 is not applied anywhere yet.
// After 307 is applied and the owner approves showing the page, replace null with:
//   supabase ? createLocationStockGateway(supabase) : null
// (and import createLocationStockGateway from ./locationStock). Until then nothing calls the database and no link is shown.
import type { LocationStockGateway } from "./locationStock";

export const locationStockGateway: LocationStockGateway | null = null;
