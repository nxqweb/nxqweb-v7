import { ClientSummaryPage } from "./ClientSummary";
import { summaryGateway } from "../lib/receptionistConfig";
import { useClientSession } from "../lib/useClientSession";

// Connects /client/summary to the database. While the switch (src/lib/receptionistConfig.ts) is null the page says it is not ready yet and nothing is read.
export function ClientSummaryRoute() {
  const ready = useClientSession(summaryGateway !== null);
  if (!ready) return <main className="nxq-page"><section className="portal-shell"><div className="empty-state" role="status">Loading...</div></section></main>;
  return <ClientSummaryPage gateway={summaryGateway} />;
}
