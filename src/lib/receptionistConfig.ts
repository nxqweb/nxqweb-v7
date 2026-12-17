// The ONE switch for the client "My calls" page (AI receptionist). It is OFF (null) because migration 306 is not applied anywhere yet.
// After 306 is applied to the database AND the owner approves showing the page, replace null with:
//   supabase ? createReceptionistGateway(supabase) : null
// (and add the createReceptionistGateway import from ./receptionistSupabaseGateway). Until then nothing calls the database and no link is shown.
import type { ReceptionistGateway } from "./receptionist";

export const receptionistGateway: ReceptionistGateway | null = null;
