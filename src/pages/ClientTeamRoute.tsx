import { ClientTeam } from "./ClientTeam";
import { teamApi } from "../lib/teamConfig";
import { useClientSession } from "../lib/useClientSession";

// Connects /client/team to the database. While staff logins are off (src/lib/staffConfig.ts) the page says it is not ready yet and nothing is read.
export function ClientTeamRoute() {
  const ready = useClientSession(teamApi !== null);
  if (!ready) return <main className="nxq-page"><section className="portal-shell"><div className="empty-state" role="status">Loading...</div></section></main>;
  return <ClientTeam api={teamApi} />;
}
