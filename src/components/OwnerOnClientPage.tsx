import { useEffect, useState } from "react";
import { ownerWithoutClient } from "../lib/ownerOnClientPage";

// Client pages have nothing to load for the owner's login, which used to look like a broken page. This says why and shows the way back.
export function OwnerOnClientPage({ onFound }: { onFound: () => void }) {
  const [found, setFound] = useState(false);
  useEffect(() => {
    let live = true;
    void ownerWithoutClient().then((yes) => { if (live && yes) { setFound(true); onFound(); } });
    return () => { live = false; };
  }, [onFound]);
  if (!found) return null;
  return (
    <main className="nxq-page">
      <section className="portal-shell">
        <div className="panel panel-wide" role="status" data-testid="owner-on-client-page">
          <h1>You're signed in as the owner</h1>
          <p>This page belongs to a client's portal, and your owner login has no client account, so there is nothing to show here. Nothing is broken.</p>
          <p className="subtle">To see what a client sees, sign out and sign in with a test client.</p>
          <div className="button-row"><a className="wide-btn" href="/owner">Go to the owner pages</a></div>
        </div>
      </section>
    </main>
  );
}
