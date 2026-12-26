import { ClientReceptionist } from "./ClientReceptionist";
import { receptionistGateway } from "../lib/receptionistConfig";
import { useClientSession } from "../lib/useClientSession";

// Connects the Receptionist tab to the database for /client/receptionist. While the one switch (src/lib/receptionistConfig.ts) is null the page shows its own "not switched on"
// message and nothing is read. Once it is on, a visitor who is not signed in goes to the login page, like the other client pages.
export function ClientReceptionistRoute() {
  const ready = useClientSession(receptionistGateway !== null);
  if (!ready) return <main className="nxq-page"><section className="portal-shell"><div className="empty-state" role="status">Loading...</div></section></main>;
  return <ClientReceptionist gateway={receptionistGateway} />;
}
