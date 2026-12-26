// The ONE switch for the "Connect Google" card on /client/google. It is OFF (null): it needs Google's approval for our own project, draft 45 applied, and the google-business function deployed.
// While it is null the card is not shown at all. docs/drafts/patches/45_google_connection.patch turns it on.
import type { GoogleProfileApi } from "./googleProfile";

export const googleProfileApi: GoogleProfileApi | null = null;
