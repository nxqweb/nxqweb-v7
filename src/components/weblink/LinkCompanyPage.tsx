import { useState } from "react";
import { Building2, LogOut, UserPlus, UsersRound } from "lucide-react";
import type { LinkMe, LinkPerson } from "../../lib/webLink";
import type { LinkApi } from "../../lib/webLinkApi";
import { signOutToLogin } from "../../lib/signOut";
import { TwoStepCard } from "../TwoStepCard";
import { InviteLink } from "./linkParts";

const roleWords = { lead: "Lead: invites companies and people, starts jobs", member: "Member: works on the jobs" };

/** The company itself: its name, its people, and the login of the person looking at it. */
export function LinkCompanyPage({ api, me, onMe }: { api: LinkApi; me: LinkMe; onMe: () => Promise<void> }) {
  const lead = me.me?.role === "lead";
  const [name, setName] = useState(me.company?.name ?? "");
  const [trade, setTrade] = useState(me.company?.trade ?? "");
  const [person, setPerson] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<LinkPerson["role"]>("member");
  const [fresh, setFresh] = useState<{ name: string; email: string; code: string } | null>(null);
  const [asking, setAsking] = useState("");
  const [said, setSaid] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function run<T>(work: Promise<{ ok: true; value: T } | { ok: false; message: string }>, words: string, then?: (value: T) => void) {
    setBusy(true); setError(""); setSaid("");
    const answer = await work;
    if (answer.ok) { then?.(answer.value); await onMe(); setSaid(words); setAsking(""); } else setError(answer.message);
    setBusy(false);
  }
  return (
    <section className="portal-shell">
      <div className="panel-title"><Building2 size={22} /><div><h1>{me.company?.name}</h1><p className="subtle">Your company on Web Link. The others on your jobs see this name.</p></div></div>
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      <div aria-live="polite" className="wl-said" role="status">{said ? <div className="auth-success">{said}</div> : null}</div>
      {fresh ? <InviteLink about={`the team of ${me.company?.name}`} invite={fresh} /> : null}
      <section className="panel panel-wide" data-testid="wl-people">
        <div className="panel-title"><UsersRound size={20} /><div><h2>Your people</h2><p className="subtle">Everybody here sees the jobs of your company, with your own notes and costs.</p></div></div>
        <ul className="wl-work">{me.people?.map((one) => (
          <li key={one.id}><div className="wl-work-top"><span><strong>{one.name}{one.id === me.me?.id ? " (you)" : ""}</strong><small>{roleWords[one.role]}</small></span>
            {lead && asking !== one.id ? <div className="client-control-row"><button aria-label={`Make ${one.name} a ${one.role === "lead" ? "member" : "lead"}`} className="icon-btn" disabled={busy} onClick={() => void run(api.setRole(one.id, one.role === "lead" ? "member" : "lead"), "Saved.")} type="button">{one.role === "lead" ? "Make a member" : "Make a lead"}</button><button aria-label={one.id === me.me?.id ? "Leave this company" : `Remove ${one.name}`} className="icon-btn" disabled={busy} onClick={() => setAsking(one.id)} type="button">{one.id === me.me?.id ? "Leave" : "Remove"}</button></div>
              : !lead && one.id === me.me?.id && asking !== one.id ? <button className="icon-btn" onClick={() => setAsking(one.id)} type="button">Leave this company</button> : null}</div>
            {asking === one.id ? <div className="client-control-row"><span>{one.id === me.me?.id ? "Then you can't open its jobs any more." : `${one.name} is out right away.`}</span><button className="icon-btn" disabled={busy} onClick={() => void run(api.removePerson(one.id), one.id === me.me?.id ? "" : `${one.name} is off the list.`)} type="button">{one.id === me.me?.id ? "Yes, leave" : "Yes, remove"}</button><button className="icon-btn" disabled={busy} onClick={() => setAsking("")} type="button">Keep</button></div> : null}
          </li>))}
          {me.invited?.map((one) => <li key={one.id}><div className="wl-work-top"><span><strong>{one.name}</strong><small>{one.email} · invited, not joined yet</small></span><button aria-label={`Take back the invitation for ${one.name}`} className="icon-btn" disabled={busy} onClick={() => { setFresh(null); void run(api.cancelInvite(one.id), `The invitation for ${one.name} does not work any more.`); }} type="button">Take it back</button></div></li>)}
        </ul>
      </section>
      {lead ? <>
        <form className="panel panel-wide wl-form" noValidate onSubmit={(event) => { event.preventDefault(); if (!person.trim() || !email.trim()) { setSaid(""); setError("Type the person's name and email address."); return; } const who = { name: person.trim(), email: email.trim() }; void run(api.invitePerson(who.name, who.email, role), "", (made) => { setFresh({ ...who, code: made.code }); setPerson(""); setEmail(""); }); }}>
          <h2>Add somebody from your company</h2>
          <div className="wl-fields">
            <div className="wl-field"><label className="auth-label" htmlFor="wl-p-name">Name</label><input autoComplete="off" className="auth-input" id="wl-p-name" maxLength={80} onChange={(event) => setPerson(event.target.value)} type="text" value={person} /></div>
            <div className="wl-field"><label className="auth-label" htmlFor="wl-p-mail">Email</label><input autoComplete="off" className="auth-input" id="wl-p-mail" maxLength={254} onChange={(event) => setEmail(event.target.value)} type="email" value={email} /></div>
            <div className="wl-field"><label className="auth-label" htmlFor="wl-p-role">What they do here</label><select className="auth-input" id="wl-p-role" onChange={(event) => setRole(event.target.value as LinkPerson["role"])} value={role}><option value="member">{roleWords.member}</option><option value="lead">{roleWords.lead}</option></select></div>
          </div>
          <div className="client-control-row"><button className="wide-btn" disabled={busy} type="submit"><UserPlus size={18} /> Make an invitation link</button></div>
        </form>
        <form className="panel panel-wide wl-form" noValidate onSubmit={(event) => { event.preventDefault(); if (!name.trim()) { setSaid(""); setError("Type the name of your company."); return; } void run(api.saveCompany(name.trim(), trade.trim()), "Saved."); }}>
          <h2>Name and trade</h2>
          <div className="wl-fields">
            <div className="wl-field"><label className="auth-label" htmlFor="wl-c-name">Company name</label><input autoComplete="organization" className="auth-input" id="wl-c-name" maxLength={120} onChange={(event) => setName(event.target.value)} type="text" value={name} /></div>
            <div className="wl-field"><label className="auth-label" htmlFor="wl-c-trade">What you do</label><input autoComplete="off" className="auth-input" id="wl-c-trade" maxLength={120} onChange={(event) => setTrade(event.target.value)} type="text" value={trade} /></div>
          </div>
          <div className="client-control-row"><button className="wide-btn" disabled={busy} type="submit">Save</button></div>
        </form>
      </> : null}
      <TwoStepCard why="Keeps your login safe even if somebody learns your password." />
      <section className="panel panel-wide"><h2>Your login</h2><div className="client-control-row"><button className="icon-btn" onClick={() => void signOutToLogin("/link")} type="button"><LogOut size={16} /> Log out</button></div></section>
    </section>
  );
}
