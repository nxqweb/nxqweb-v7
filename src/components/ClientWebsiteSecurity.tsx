import { useEffect, useState } from "react";
import { Clock, ShieldAlert, ShieldCheck } from "lucide-react";
import { loadShield, shieldTime } from "../lib/shieldGateway";
import { buildShieldView, type ShieldView } from "../lib/shieldView";
import "../styles/shield.css";

// The Shield card on the portal home: one line on how the website is doing, and the way to the full tab. (It used to read tables nothing ever filled,
// so it said "not checked" next to a website that was checked every hour.)
export function ClientWebsiteSecurity() {
  const [view, setView] = useState<ShieldView | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    void loadShield().then((result) => {
      if (!active) return;
      if (result.state === "ready") setView(buildShieldView(result.data, Date.now(), shieldTime));
      else setFailed(result.state === "failed");
    });
    return () => { active = false; };
  }, []);

  const Icon = view?.tone === "good" ? ShieldCheck : view?.tone === "problem" ? ShieldAlert : Clock;
  return (
    <section className="panel panel-wide" data-testid="shield-card">
      <div className={`nxq-shield-status ${view?.tone ?? "waiting"}`}>
        <Icon size={24} aria-hidden />
        <div><h2>Shield</h2><p role="status">{view ? `${view.headline} ${view.detail}` : failed ? "Your Shield could not be loaded right now. Your website is not affected." : "Loading your Shield..."}</p></div>
      </div>
      <a className="icon-btn" href="/client/shield"><ShieldCheck size={16} aria-hidden /> Open Shield</a>
    </section>
  );
}
