import { useEffect, useState } from "react";
import { ArrowRight, Building2, Link2 } from "lucide-react";
import { jobHref, sideWords, tabsFor, type LinkMe, type LinkSide } from "../../lib/webLink";
import { dropLinkInvite, type LinkApi, type OpenInvite } from "../../lib/webLinkApi";
import { signOutToLogin } from "../../lib/signOut";

/** The first steps after a login: say yes to an invitation, or set up the company. */
export function LinkStart({ api, code, me, onDone, onNoCode }: { api: LinkApi; code: string; me: LinkMe; onDone: (to: string) => Promise<void>; onNoCode: () => void }) {
  const [invite, setInvite] = useState<OpenInvite | null>(null);
  const [error, setError] = useState("");
  const [bad, setBad] = useState(false);
  const [busy, setBusy] = useState(false);
  const [company, setCompany] = useState("");
  const [person, setPerson] = useState("");
  const [trade, setTrade] = useState("");
  useEffect(() => {
    if (!code) return;
    let here = true;
    void api.readInvite(code).then((found) => {
      if (!here) return;
      if (!found.ok) { setError(found.message); setBad(true); return; }
      setInvite(found.value);
      if (found.value.for === "company") setCompany(found.value.name); else setPerson(found.value.name);
    });
    return () => { here = false; };
  }, [api, code]);
  const forCompany = !code || invite?.for === "company";
  const needsCompany = forCompany && !me.company;
  const needsPerson = !me.company;

  async function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (needsPerson && !person.trim()) { setError("Type your name."); return; }
    if (needsCompany && !company.trim()) { setError("Type the name of your company."); return; }
    setBusy(true); setError("");
    if (!code) {
      const made = await api.startCompany(company.trim(), person.trim(), trade.trim());
      if (made.ok) { await onDone("/link"); return; }
      setBusy(false); setError(made.message); return;
    }
    const taken = await api.accept(code, person.trim(), company.trim(), trade.trim());
    if (!taken.ok) { setBusy(false); setError(taken.message); return; }
    dropLinkInvite();
    await onDone(taken.value.job ? jobHref(taken.value.job, tabsFor((invite?.side ?? "partner") as LinkSide)[0]) : "/link");
  }

  if (code && !invite && !bad) return <section className="portal-shell"><div className="empty-state" role="status">Opening your invitation…</div></section>;
  if (bad) return (
    <section className="portal-shell"><section className="panel panel-wide" data-testid="wl-bad-invite"><h1>This invitation does not open</h1><div className="auth-error" role="alert">{error}</div>
      <div className="client-control-row"><button className="wide-btn" onClick={() => { dropLinkInvite(); onNoCode(); }} type="button">Go on without it</button><button className="icon-btn" onClick={() => void signOutToLogin("/link/join")} type="button">Use another login</button></div></section></section>
  );
  const side = invite?.side as LinkSide | null | undefined;
  return (
    <section className="portal-shell">
      <form className="panel panel-wide wl-form wl-start" data-testid="wl-start" noValidate onSubmit={(event) => void send(event)}>
        <div className="panel-title">{code ? <Link2 size={22} /> : <Building2 size={22} />}<div><h1>{!code ? "Set up your company" : forCompany ? `${invite?.from} invites you to ${invite?.job}` : `Join ${invite?.from}`}</h1>
          <p className="subtle">{!code ? "This is what the other companies on a job see. You can change it later." : forCompany ? `${me.company ? `${me.company.name} joins` : "Your company joins"} the job. ${side ? sideWords[side].can : ""}` : "You see the jobs of this company, with its own notes and costs."}</p></div></div>
        {error ? <div className="auth-error" role="alert">{error}</div> : null}
        <div className="wl-fields">
          {needsCompany ? <><div className="wl-field"><label className="auth-label" htmlFor="wl-s-company">Company name</label><input autoComplete="organization" className="auth-input" id="wl-s-company" maxLength={120} onChange={(event) => setCompany(event.target.value)} type="text" value={company} /></div>
            <div className="wl-field"><label className="auth-label" htmlFor="wl-s-trade">What you do (you can leave this empty)</label><input autoComplete="off" className="auth-input" id="wl-s-trade" maxLength={120} onChange={(event) => setTrade(event.target.value)} placeholder="For example concrete" type="text" value={trade} /></div></> : null}
          {needsPerson ? <div className="wl-field"><label className="auth-label" htmlFor="wl-s-person">Your name</label><input autoComplete="name" className="auth-input" id="wl-s-person" maxLength={80} onChange={(event) => setPerson(event.target.value)} type="text" value={person} /></div> : null}
        </div>
        <div className="client-control-row"><button className="wide-btn" disabled={busy} type="submit">{busy ? "One moment..." : !code ? "Set it up" : forCompany ? "Join this job" : "Join"} <ArrowRight size={18} /></button>
          {code ? <button className="icon-btn" disabled={busy} onClick={() => { dropLinkInvite(); onNoCode(); }} type="button">Not now</button> : null}
          {!me.company ? <button className="icon-btn" disabled={busy} onClick={() => void signOutToLogin("/link")} type="button">Use another login</button> : null}</div>
      </form>
    </section>
  );
}
