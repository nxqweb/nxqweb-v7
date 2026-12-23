import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Clock, ListChecks, RefreshCcw, ShieldAlert, ShieldBan, ShieldCheck } from "lucide-react";
import { formGuardOn } from "../lib/formGuard";
import { loadShield, shieldTime } from "../lib/shieldGateway";
import { buildShieldView, type ShieldTone, type ShieldView } from "../lib/shieldView";
import "../styles/report-value.css";
import "../styles/shield.css";

const toneIcon: Record<ShieldTone, typeof ShieldCheck> = { good: ShieldCheck, problem: ShieldAlert, waiting: Clock };

export function ClientShield() {
  const [view, setView] = useState<ShieldView | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await loadShield();
    if (result.state === "signed_out") { window.location.replace("/portal/login"); return; }
    setFailed(result.state === "failed");
    if (result.state === "ready") setView(buildShieldView(result.data, Date.now(), shieldTime, formGuardOn));
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const Icon = toneIcon[view?.tone ?? "waiting"];
  return (
    <main className="nxq-page">
      <section className="portal-shell">
        <div className="panel-title panel-title-row">
          <div className="panel-title"><ShieldCheck size={24} aria-hidden /><div><h1>Shield</h1><p className="subtle">What we watch on your website, and what we kept out.</p></div></div>
          <div className="nxq-shield-actions">
            <button className="icon-btn" type="button" onClick={() => void load()} disabled={loading}><RefreshCcw size={16} aria-hidden /> Refresh</button>
            <a className="icon-btn" href="/client"><ArrowLeft size={16} aria-hidden /> Back to portal</a>
          </div>
        </div>

        {failed ? <div className="auth-error" role="alert">Shield could not be loaded right now. Your website is not affected. Please try again in a moment.</div> : null}
        {loading && !view ? <div className="empty-state" role="status">Loading your Shield...</div> : null}

        {view ? (
          <div className="nxq-shield-page">
            <section className="panel panel-wide" data-testid="shield-summary">
              <div className={`nxq-shield-status ${view.tone}`} role="status"><Icon size={32} aria-hidden /><div><h2>{view.headline}</h2><p>{view.detail}</p></div></div>
              {view.tiles.length ? <dl className="nxq-value-grid">{view.tiles.map((tile) => <div className="nxq-value-tile" key={tile.key}><dt>{tile.label}</dt><dd className="nxq-value-number">{tile.value}</dd><dd className="nxq-value-hint">{tile.hint}</dd></div>)}</dl> : null}
            </section>

            <section className="panel panel-wide" data-testid="shield-log">
              <div className="panel-title"><ShieldBan size={20} aria-hidden /><div><h2>What we stopped</h2><p className="subtle">{formGuardOn ? "Bot and junk sends on your forms, newest first." : "Bot and junk sends on your contact form, newest first. Booking, order and request pages have limits of their own, which are not counted here yet."}</p></div></div>
              {!view.countsOn ? <div className="empty-state">This list is not switched on for your account yet.</div>
                : view.log.length === 0 ? <div className="empty-state">Nothing needed stopping in the last 30 days.</div>
                  : <ul className="nxq-shield-list">{view.log.map((row) => <li key={row.key}><div><strong>{row.form}</strong><span>{row.reason}</span></div><div className="nxq-shield-side"><strong>{row.tries}</strong><span>{row.at}</span></div></li>)}</ul>}
              {view.log.length ? <p className="subtle">We never keep a visitor's address, so this list can't show who it was. If a real customer says they could not get through, <a href="/client">message us</a>.</p> : null}
            </section>

            {view.rows.length ? (
              <section className="panel panel-wide" data-testid="shield-checks">
                <div className="panel-title"><ListChecks size={20} aria-hidden /><div><h2>What we watch</h2><p className="subtle">The newest result of each check.</p></div></div>
                <ul className="nxq-shield-list">{view.rows.map((row) => { const RowIcon = toneIcon[row.tone]; return <li key={row.key}><div><strong>{row.label}</strong><span>{row.detail}</span></div><div className={`nxq-shield-side nxq-shield-tag ${row.tone}`}><RowIcon size={16} aria-hidden /> {row.status}</div></li>; })}</ul>
                <div className="nxq-shield-actions"><a className="icon-btn" href="/client/health">Every recent check</a><a className="icon-btn" href="/client/domain">Domain</a></div>
              </section>
            ) : null}
          </div>
        ) : null}
      </section>
    </main>
  );
}
