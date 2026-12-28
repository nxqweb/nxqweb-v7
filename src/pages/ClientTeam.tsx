import { useCallback, useEffect, useState } from "react";
import { Copy, History, Mail, ShieldCheck, UserPlus, UsersRound } from "lucide-react";
import { PlaceChecks } from "../components/PlaceChecks";
import { TeamPlaces } from "../components/TeamPlaces";
import { formatDateTimeShort } from "../lib/format";
import { noPlaces, placeWords, readPlaces, type Places } from "../lib/places";
import { roleLabel, staffRoles, type StaffRole } from "../lib/staffAccess";
import { inviteLink, type Team, type TeamAnswer, type TeamApi, type TeamMember } from "../lib/teamApi";
import { supabase } from "../lib/supabaseClient";
import "../styles/staff.css";

const day = (when: string) => new Date(when).toLocaleDateString(undefined, { month: "long", day: "numeric" });
const inviteMail = (invite: { email: string; name: string; link: string }) =>
  `mailto:${encodeURIComponent(invite.email)}?subject=${encodeURIComponent("Your login for our team")}&body=${encodeURIComponent(`Hi ${invite.name},\n\nhere is your invitation to our team. Open the link and create your own login with this email address:\n\n${invite.link}\n\nIt works once and for seven days.`)}`;

// The main account's Team page: a login of their own for everybody who helps, each with a role. Only the main account sees it; staff can't open it and the database refuses them.
export function ClientTeam({ api }: { api: TeamApi | null }) {
  const [team, setTeam] = useState<Team | null>(null);
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<StaffRole>("orders");
  const [fresh, setFresh] = useState<{ email: string; name: string; link: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [removing, setRemoving] = useState("");
  const [places, setPlaces] = useState<Places>(noPlaces);
  const [worksAt, setWorksAt] = useState<string[] | null>(null); // null: the whole business
  const byPlace = places.list.length > 1 && role !== "products"; // products are the same at every location

  const load = useCallback(async () => {
    if (!api) return;
    const [answer, found] = await Promise.all([api.load(), supabase ? readPlaces(supabase) : noPlaces]);
    setPlaces(found);
    if (answer.ok) { setTeam(answer.value); setFailed(""); } else setFailed("Your team could not be loaded right now. Please try again shortly.");
  }, [api]);
  useEffect(() => { void load(); }, [load]);

  async function run(key: string, work: () => Promise<TeamAnswer<unknown>>, done: string) {
    setBusy(key); setError(""); setMessage("");
    const answer = await work();
    if (answer.ok) { setMessage(done); await load(); } else setError(answer.message);
    setBusy(""); setRemoving("");
    return answer.ok;
  }

  async function invite(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!api || busy) return;
    const person = { email: email.trim(), name: name.trim() };
    if (!person.name || !person.email) { setMessage(""); setError("Type the person's name and email address."); return; }
    if (byPlace && worksAt && !worksAt.length) { setMessage(""); setError("Pick at least one location, or choose the whole business."); return; }
    setBusy("invite"); setError(""); setMessage(""); setFresh(null);
    const answer = await api.invite(person.email, person.name, role, byPlace ? worksAt ?? [] : undefined);
    if (answer.ok) { setFresh({ ...person, link: inviteLink(window.location.origin, answer.value.code) }); setCopied(false); setEmail(""); setName(""); setWorksAt(null); await load(); } else setError(answer.message);
    setBusy("");
  }
  async function copy() {
    if (!fresh) return;
    try { await navigator.clipboard.writeText(fresh.link); setCopied(true); } catch { setError("Could not copy automatically. Please select the link and copy it."); }
  }

  const used = team ? team.members.length + team.invites.length : 0;
  const free = team ? Math.max(team.seats - used, 0) : 0;
  return (
    <main className="nxq-page"><section className="portal-shell">
      <div className="panel-title"><UsersRound size={22} /><div><h1>Team</h1><p className="subtle">Give everybody who helps you their own login. They only see your business, and only what their role allows. Billing, deleting things, your website and this page stay with you.</p></div></div>
      {!api ? <div className="empty-state" data-testid="team-off" role="status">Staff logins are not open yet. Check back soon.</div> : null}
      {api && !team && !failed ? <div className="empty-state" role="status">Loading your team...</div> : null}
      {failed ? <div className="auth-error" role="alert">{failed}</div> : null}
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      {message ? <div className="auth-success" role="status">{message}</div> : null}

      {fresh ? (
        <section className="panel panel-wide" data-testid="team-fresh">
          <div className="panel-title"><Mail size={20} /><div><h2>Send this link to {fresh.name}</h2><p className="subtle">We don't send it for you. It works once, for seven days, and only with {fresh.email}. You see it only now.</p></div></div>
          <label className="auth-label" htmlFor="team-link">Invitation link</label>
          <input className="auth-input" id="team-link" onFocus={(event) => event.currentTarget.select()} readOnly value={fresh.link} />
          <div className="client-control-row"><button className="wide-btn" onClick={() => void copy()} type="button"><Copy size={16} /> {copied ? "Link copied" : "Copy link"}</button><a className="icon-btn" href={inviteMail(fresh)}><Mail size={16} /> Write an email</a></div>
        </section>
      ) : null}

      {api && team ? <>
        <section className="panel panel-wide" data-testid="team-people">
          <div className="panel-title"><UsersRound size={20} /><div><h2>Your people</h2><p className="subtle" data-testid="team-seats">{team.seats === 0 ? "Your plan has no staff logins yet." : `${used} of ${team.seats} staff logins in use. Your own login does not count.`}</p></div></div>
          {!team.members.length && !team.invites.length ? <div className="empty-state">Only you so far.</div> : null}
          {team.members.map((member) => <Member api={api} asking={removing === member.id} busy={Boolean(busy)} key={member.id} member={member} places={places} onAsk={setRemoving} run={run} />)}
          {team.invites.map((item) => (
            <article className="owner-message-card" data-testid="team-invite" key={item.id}>
              <div className="staff-person"><strong>{item.name}</strong><span className="subtle">{item.email} · {roleLabel(item.role)}{item.places.length ? ` at ${placeWords(places.list, item.places)}` : ""} · invited, the link works until {day(item.expiresAt)}</span></div>
              <button aria-label={`Take back the invitation for ${item.name}`} className="icon-btn" disabled={Boolean(busy)} onClick={() => { setFresh(null); void run(item.id, () => api.cancelInvite(item.id), `The invitation for ${item.name} does not work any more.`); }} type="button">Take it back</button>
            </article>
          ))}
        </section>

        {team.seats > 0 ? (
          <form className="panel panel-wide" onSubmit={(event) => void invite(event)}>
            <div className="panel-title"><UserPlus size={20} /><div><h2>Add somebody</h2><p className="subtle">{free ? "They pick their own password. You never see it." : "All staff logins of your plan are in use. Remove somebody first, or move to a bigger plan."}</p></div></div>
            <fieldset disabled={Boolean(busy) || !free} style={{ border: 0, margin: 0, padding: 0 }}>
              <div className="setup-form-grid">
                <label><span>Name</span><input autoComplete="off" className="auth-input" maxLength={80} onChange={(event) => setName(event.target.value)} value={name} /></label>
                <label><span>Email</span><input autoComplete="off" className="auth-input" maxLength={254} onChange={(event) => setEmail(event.target.value)} type="email" value={email} /></label>
              </div>
              <fieldset className="staff-roles">
                <legend className="auth-label">What can they do?</legend>
                {staffRoles.map((item) => <label className="staff-role" key={item.key}><input checked={role === item.key} name="team-role" onChange={() => setRole(item.key)} type="radio" value={item.key} /><span><strong>{item.label}</strong><small className="subtle">{item.can}</small></span></label>)}
              </fieldset>
              {byPlace ? <PlaceChecks list={places.list} name="team-new-place" onPick={setWorksAt} picked={worksAt} /> : null}
              <button className="wide-btn" type="submit"><UserPlus size={16} /> {busy === "invite" ? "Making the link..." : "Make an invitation link"}</button>
            </fieldset>
          </form>
        ) : null}

        {team.seats > 0 && places.list.length > 1 ? <TeamPlaces onSaved={load} places={places} /> : null}

        <section className="panel panel-wide">
          <div className="panel-title"><ShieldCheck size={20} /><div><h2>Two-step login for the team</h2><p className="subtle">{team.requireTwoStep ? "On. Nobody on your team gets in without a code from an app on their phone." : "Off. Turn it on, and everybody needs a code from an app on their phone. They set it up at their next visit."}</p></div></div>
          <button className="icon-btn" disabled={Boolean(busy)} onClick={() => void run("two-step", () => api.requireTwoStep(!team.requireTwoStep), team.requireTwoStep ? "Two-step login is optional for your team now." : "Everybody on your team needs two-step login now.")} type="button">{team.requireTwoStep ? "Make it optional" : "Ask everybody for it"}</button>
        </section>

        <section className="panel panel-wide" data-testid="team-log">
          <div className="panel-title"><History size={20} /><div><h2>Who did what</h2><p className="subtle">What your staff changed in the last 90 days. Older lines are deleted.</p></div></div>
          {team.activity.length ? <ul className="staff-log">{team.activity.map((line) => <li key={line.id}><span><strong>{line.who}</strong> {line.what.charAt(0).toLowerCase() + line.what.slice(1)}{line.about ? `: ${line.about}` : ""}</span><time className="subtle" dateTime={line.at}>{formatDateTimeShort(line.at)}</time></li>)}</ul> : <div className="empty-state">Nothing yet.</div>}
        </section>
      </> : null}
    </section></main>
  );
}

function Member({ api, asking, busy, member, onAsk, places, run }: { api: TeamApi; asking: boolean; busy: boolean; member: TeamMember; places: Places; onAsk: (id: string) => void; run: (key: string, work: () => Promise<TeamAnswer<unknown>>, done: string) => Promise<boolean> }) {
  const [choosing, setChoosing] = useState(false);
  const [picked, setPicked] = useState<string[] | null>(null);
  const where = placeWords(places.list, member.places);
  const mayPick = member.role !== "products" && (places.list.length > 1 || member.places.length > 0);
  return (
    <article className="owner-message-card" data-testid="team-member">
      <div className="staff-person"><strong>{member.name}{member.paused ? " (paused)" : ""}</strong><span className="subtle">{member.email} · since {day(member.since)} · two-step login {member.twoStep ? "on" : "off"}{mayPick ? ` · works for ${where}` : ""}</span></div>
      <div className="client-control-row">
        <select aria-label={`Role of ${member.name}`} className="auth-input" disabled={busy} onChange={(event) => { const next = event.target.value as StaffRole; void run(member.id, () => api.change(member.id, { role: next }), `${member.name} is now: ${roleLabel(next)}.`); }} value={member.role}>{staffRoles.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select>
        {asking ? <>
          <span>{member.name} is out right away. What they did stays saved.</span>
          <button className="icon-btn" disabled={busy} onClick={() => void run(member.id, () => api.remove(member.id), `${member.name} is not on your team any more.`)} type="button">Yes, remove</button>
          <button className="icon-btn" disabled={busy} onClick={() => onAsk("")} type="button">Keep</button>
        </> : <>
          <button aria-label={`${member.paused ? "Let in again" : "Pause"} ${member.name}`} className="icon-btn" disabled={busy} onClick={() => void run(member.id, () => api.change(member.id, { paused: !member.paused }), member.paused ? `${member.name} can work again.` : `${member.name} can't get in until you let them in again.`)} type="button">{member.paused ? "Let in again" : "Pause"}</button>
          <button aria-label={`Remove ${member.name}`} className="icon-btn" disabled={busy} onClick={() => onAsk(member.id)} type="button">Remove</button>
        </>}
        {mayPick && !choosing && !asking ? <button aria-label={`Change where ${member.name} works`} className="icon-btn" disabled={busy} onClick={() => { setPicked(member.places.length ? member.places.filter((id) => places.list.some((place) => place.id === id)) : null); setChoosing(true); }} type="button">Locations</button> : null}
      </div>
      {choosing ? <div className="place-change">
        <PlaceChecks list={places.list} name={`place-of-${member.id}`} onPick={setPicked} picked={picked} />
        <div className="client-control-row">
          <button className="icon-btn" disabled={busy || picked?.length === 0} onClick={() => void run(member.id, () => api.change(member.id, { places: picked ?? [] }), `${member.name} works for ${placeWords(places.list, picked ?? [])} now.`).then((ok) => { if (ok) setChoosing(false); })} type="button">Save</button>
          <button className="icon-btn" disabled={busy} onClick={() => setChoosing(false)} type="button">Leave it</button>
        </div>
      </div> : null}
    </article>
  );
}
