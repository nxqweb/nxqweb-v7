// The switches for the client's Receptionist tab and the summary page. They are OFF (null) because draft 60 (docs/drafts/migrations/60_receptionist_tab.sql) is not applied anywhere yet.
// Migration 306 (the first half) is on staging, switched off. After draft 60 is applied AND the owner approves showing the pages, replace the two nulls with:
//   supabase ? createReceptionistGateway(supabase, { bookings: ownerBookingGateway, calendarFeedUrl: null, calendarConnect: null }) : null
//   supabase ? createSummaryGateway(supabase, ownerBookingGateway) : null
// (and add the imports from ./receptionistSupabaseGateway, ./bookingConfig and ./supabaseClient). calendarFeedUrl stays null until the calendar-feed function is deployed;
// then it is that function's address. calendarConnect stays null until draft 84 is applied and the calendar-connect function is deployed; then it is { googleSignIn: false }, and true once our Google keys
// are in. Until then nothing calls the database and no link is shown.
import type { SummaryGateway } from "./clientSummary";
import type { ReceptionistGateway } from "./receptionist";

export const receptionistGateway: ReceptionistGateway | null = null;
export const summaryGateway: SummaryGateway | null = null;
