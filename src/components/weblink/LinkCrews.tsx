import { useState } from "react";
import { HardHat, Phone, UserPlus } from "lucide-react";
import { dayOf, daysWords, dayWords, isDone, isHere, lateNews, rightAt, sideWords, spanWords, upper, workSteps, workTone, workWords, type LateChain, type LinkCompany, type LinkJob, type LinkSide, type LinkWork } from "../../lib/webLink";
import type { LinkApi } from "../../lib/webLinkApi";
import { LineForm } from "./LineForm";
import { HoldsUp, LateNote, RunningLate } from "./LinkLate";
import { InviteLink, ToneChip } from "./linkParts";

type Fresh = { name: string; email: string; code: string };

/** Who is on the job, what they do, when they are on site and what they wait for. */
export function LinkCrews({ api, chain, job, now, open, onChanged, onLeft, onStale }: { api: LinkApi; chain: LateChain; job: LinkJob; now: Date; open: string; onChanged: (said: string) => Promise<void>; onStale: () => Promise<void>; onLeft: () => void }) {
  const [adding, setAdding] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [editing, setEditing] = useState(open);
  const [fresh, setFresh] = useState<Fresh | null>(null);
  const side = job.seat.side;
  const mayInvite = job.seat.lead && (side === "runner" || side === "partner");
  const finish = async (said: string) => { setAdding(false); setEditing(""); await onChanged(said); };
  const work = (company: LinkCompany) => job.work.filter((item) => (company.mine ? item.mine : !item.mine && item.company === company.name));
  const shown = new Set(job.companies.flatMap((company) => work(company).map((item) => item.id)));
  const rest = job.work.filter((item) => !shown.has(item.id));
  const line = (item: LinkWork) => <Work onStale={onStale} api={api} chain={chain} now={now} editing={editing === item.id} job={job} key={item.id} onDone={finish} onEdit={(on) => { setAdding(false); setEditing(on ? item.id : ""); }} today={dayOf(now)} w={item} />;
  return (
    <>
      <div className="panel wl-head"><h2>{side === "supplier" ? "Who you work with" : "Companies and crews"}</h2>
        <div className="client-control-row">
          {(side === "runner" || side === "partner") && !isDone(job) ? adding ? null : <button className="wide-btn" onClick={() => { setAdding(true); setEditing(""); }} type="button"><HardHat size={18} /> Add work</button> : null}
          {mayInvite && !inviting ? <button className="icon-btn" onClick={() => { setInviting(true); setFresh(null); }} type="button"><UserPlus size={16} /> {side === "runner" ? "Invite a company" : "Invite your supplier"}</button> : null}
        </div>
      </div>
      {fresh ? <InviteLink about={`the job ${job.job.name}`} invite={fresh} /> : null}
      {inviting ? <InviteCompany api={api} job={job} onClose={() => setInviting(false)} onFresh={async (made) => { setInviting(false); setFresh(made); await onChanged(""); }} /> : null}
      {adding ? <section className="panel panel-wide"><h3>What your crew does</h3><LineForm api={api} job={job} kind="work" line={null} onClose={() => setAdding(false)} onDone={finish} /></section> : null}
      <ul className="wl-cards" data-testid="wl-companies">
        {job.companies.map((company) => <Company api={api} company={company} job={job} key={company.id} onChanged={onChanged} onFresh={async (made) => { setFresh(made); await onChanged(""); }} onLeft={onLeft}>{work(company).map(line)}</Company>)}
      </ul>
      {rest.length ? <><h2>From companies that are off the job</h2><ul className="wl-cards"><li className="panel wl-card"><ul className="wl-work">{rest.map(line)}</ul></li></ul></> : null}
    </>
  );
}

function Company({ api, children, company, job, onChanged, onFresh, onLeft }: { api: LinkApi; children: React.ReactNode[]; company: LinkCompany; job: LinkJob; onChanged: (said: string) => Promise<void>; onFresh: (made: Fresh) => Promise<void>; onLeft: () => void }) {
  const [mode, setMode] = useState<"" | "edit" | "leave" | "code">("");
  const [does, setDoes] = useState(company.does ?? "");
  const [person, setPerson] = useState(company.contact_name ?? "");
  const [phone, setPhone] = useState(company.contact_phone ?? "");
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { side, lead } = job.seat;
  const invited = company.status === "invited";
  const mayEdit = !invited && (company.mine ? side !== "viewer" : side === "runner" || company.ours);
  const mayRemove = lead && company.side !== "runner" && (company.mine || side === "runner" || company.ours);
  async function run<T>(work: Promise<{ ok: true; value: T } | { ok: false; message: string }>, then: (value: T) => Promise<void> | void) {
    setBusy(true); setError("");
    const answer = await work;
    setBusy(false);
    if (answer.ok) { setMode(""); await then(answer.value); } else setError(answer.message);
  }
  const remove = () => (invited && company.invite
    ? run(api.cancelInvite(company.invite.id), () => onChanged(`The invitation for ${company.name} does not work any more.`))
    : run(api.leave(job.job.id, company.id), () => (company.mine ? onLeft() : onChanged(`${company.name} is off the job.`))));
  const id = `wl-co-${company.id}`;
  return (
    <li className="panel wl-card" data-testid="wl-company">
      <div className="wl-card-top"><div><h3>{company.name}{company.mine ? " (you)" : ""}</h3><p className="subtle">{[sideWords[company.side].label, company.does].filter(Boolean).join(" · ")}</p></div>{invited ? <span className="wl-chip is-risk">Not joined yet</span> : null}</div>
      {company.contact_name || company.contact_phone ? <p className="wl-contact"><Phone aria-hidden="true" size={16} /> {company.contact_name}{company.contact_phone ? <> <a href={`tel:${company.contact_phone.replace(/[^+\d]/g, "")}`}>{company.contact_phone}</a></> : null}</p> : null}
      {children.length ? <ul className="wl-work">{children}</ul> : null}
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      {mode === "edit" ? (
        <form className="wl-form" onSubmit={(event) => { event.preventDefault(); void run(api.saveSeat(job.job.id, company.id, company.mine ? { does, contact_name: person, contact_phone: phone } : { does }), () => onChanged("Saved.")); }}>
          <div className="wl-fields">
            <div className="wl-field"><label className="auth-label" htmlFor={`${id}-does`}>What {company.mine ? "you do" : "they do"} on this job</label><input autoComplete="off" className="auth-input" id={`${id}-does`} maxLength={200} onChange={(event) => setDoes(event.target.value)} type="text" value={does} /></div>
            {company.mine ? <><div className="wl-field"><label className="auth-label" htmlFor={`${id}-person`}>Who to call</label><input autoComplete="off" className="auth-input" id={`${id}-person`} maxLength={80} onChange={(event) => setPerson(event.target.value)} type="text" value={person} /></div>
              <div className="wl-field"><label className="auth-label" htmlFor={`${id}-phone`}>Phone</label><input autoComplete="off" className="auth-input" id={`${id}-phone`} maxLength={30} onChange={(event) => setPhone(event.target.value)} type="tel" value={phone} /></div></> : null}
          </div>
          <div className="client-control-row"><button className="wide-btn" disabled={busy} type="submit">Save</button><button className="icon-btn" disabled={busy} onClick={() => setMode("")} type="button">Close</button></div>
        </form>
      ) : mode === "code" ? (
        <form className="wl-form" onSubmit={(event) => { event.preventDefault(); void run(api.newCode(company.id, email.trim()), (made) => onFresh({ name: company.name, email: email.trim(), code: made.code })); }}>
          <div className="wl-field"><label className="auth-label" htmlFor={`${id}-mail`}>Their email address</label><input autoComplete="off" className="auth-input" id={`${id}-mail`} onChange={(event) => setEmail(event.target.value)} required type="email" value={email} /></div>
          <div className="client-control-row"><button className="wide-btn" disabled={busy} type="submit">Make a new link</button><button className="icon-btn" disabled={busy} onClick={() => setMode("")} type="button">Close</button></div>
        </form>
      ) : mode === "leave" ? (
        <div className="client-control-row" role="group" aria-label={`Take ${company.name} off the job?`}><span>{invited ? "The link stops working right away." : `${company.mine ? "You" : company.name} can't open this job any more. What was shared stays, private notes go.`}</span><button className="icon-btn" disabled={busy} onClick={() => void remove()} type="button">{invited ? "Yes, take it back" : company.mine ? "Yes, leave" : "Yes, take them off"}</button><button className="icon-btn" disabled={busy} onClick={() => setMode("")} type="button">Keep</button></div>
      ) : mayEdit || mayRemove ? (
        <div className="client-control-row">
          {mayEdit ? <button aria-label={`Change ${company.name}`} className="icon-btn" onClick={() => setMode("edit")} type="button">Change</button> : null}
          {invited && lead && company.ours ? <button aria-label={`New link for ${company.name}`} className="icon-btn" onClick={() => { setEmail(company.invite?.email ?? ""); setMode("code"); }} type="button">New link</button> : null}
          {mayRemove ? <button aria-label={invited ? `Take back the invitation for ${company.name}` : company.mine ? "Leave this job" : `Take ${company.name} off the job`} className="icon-btn" onClick={() => setMode("leave")} type="button">{invited ? "Take it back" : company.mine ? "Leave this job" : "Take off the job"}</button> : null}
        </div>
      ) : null}
    </li>
  );
}

function Work({ api, chain, editing, job, now, onDone, onEdit, today, w, onStale }: { api: LinkApi; chain: LateChain; now: Date; onStale: () => Promise<void>; editing: boolean; job: LinkJob; onDone: (said: string) => Promise<void>; onEdit: (on: boolean) => void; today: string; w: LinkWork }) {
  const right = rightAt(job, w);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function step(to: LinkWork["status"]) {
    setBusy(true); setError("");
    const saved = await api.save("work", job.job.id, w.id, { status: to, version: w.version });
    setBusy(false);
    if (saved.ok) await onDone(`${w.name}: ${workWords[to].toLowerCase()}.`); else { setError(saved.message); if (saved.hint) await onStale(); }
  }
  const waits = job.materials.find((m) => m.id === w.waits_for);
  const after = job.work.find((other) => other.id === w.after_id), due = job.deadlines.find((d) => d.id === w.due_id);
  const { tone, why, told } = isDone(job) ? { tone: "fine" as const, why: "", told: false } : workTone(w, today, lateNews(job, w.id));
  const pushed = w.status === "done" ? null : chain.because(w.id);
  return (
    <li id={w.id} data-testid="wl-work">
      <div className="wl-work-top"><span><strong>{w.name}</strong><small>{[w.people ? `${w.people} ${w.people === 1 ? "person" : "people"}` : "", upper(spanWords(w.starts_on, w.ends_on, today)), w.seen_by === "own" ? "only your company sees this" : w.seen_by === "runner" ? "not shared with everybody" : ""].filter(Boolean).join(" · ")}</small></span>
        <span className={`wl-chip${w.status === "waiting" ? " is-risk" : w.status === "done" ? " is-done" : ""}`}>{workWords[w.status]}</span>
        {!editing ? <button aria-label={`${right === "none" ? "Your own note at" : "Change"} ${w.name}`} className="icon-btn" onClick={() => onEdit(true)} type="button">{right === "none" ? "Note" : "Change"}</button> : null}</div>
      {waits && !isHere(waits) ? <p className="subtle">Waits for {waits.name}{waits.promised_for ? `, promised for ${dayWords(waits.promised_for, today)}` : ""}.</p> : null}
      {after || due ? <p className="subtle">{[after ? `Starts after ${after.name}${after.status === "done" ? ", which is done" : ""}.` : "", due ? `Has to be ready for ${due.name}, ${dayWords(due.due_on, today)}.` : ""].filter(Boolean).join(" ")}</p> : null}
      {why && !told ? <p className={`wl-why is-${tone}`}><ToneChip tone={tone} /> {why}.</p> : null}
      {pushed ? <p className="wl-why is-risk"><ToneChip tone="risk" /> {pushed.days === null ? "It may have to wait" : `It could start ${daysWords(pushed.days)} later`} because of {pushed.cause}.</p> : null}
      <LateNote id={w.id} job={job} now={now} />
      <HoldsUp held={chain.held("work", w.id)} />
      {w.note && !editing ? <p className="wl-own"><strong>Your note:</strong> {w.note}</p> : null}
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      {editing ? <LineForm api={api} job={job} kind="work" line={w} onClose={() => onEdit(false)} onDone={onDone} onStale={onStale} /> : <div className="client-control-row">{workSteps(w, right, today).map((one) => <button aria-label={`${one.label}: ${w.name}`} className="icon-btn" disabled={busy} key={one.to} onClick={() => void step(one.to)} type="button">{one.label}</button>)}<RunningLate api={api} job={job} kind="work" line={w} now={now} onDone={onDone} onStale={onStale} /></div>}
    </li>
  );
}

function InviteCompany({ api, job, onClose, onFresh }: { api: LinkApi; job: LinkJob; onClose: () => void; onFresh: (made: Fresh) => Promise<void> }) {
  const sides: LinkSide[] = job.seat.side === "runner" ? ["partner", "supplier", "viewer"] : ["supplier"];
  const [side, setSide] = useState<LinkSide>(sides[0]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [does, setDoes] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim() || !email.trim()) { setError("Type the name of the company and the email address of one person there."); return; }
    setBusy(true); setError("");
    const made = await api.inviteCompany(job.job.id, name.trim(), email.trim(), side, does.trim());
    setBusy(false);
    if (made.ok) await onFresh({ name: name.trim(), email: email.trim(), code: made.value.code }); else setError(made.message);
  }
  return (
    <form className="panel panel-wide wl-form" data-testid="wl-invite" noValidate onSubmit={(event) => void send(event)}>
      <h3>{job.seat.side === "runner" ? "Invite a company" : "Invite your supplier"}</h3>
      <p className="subtle">It costs them nothing to join. You get a link to send to them yourself.</p>
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      <div className="wl-fields">
        <div className="wl-field"><label className="auth-label" htmlFor="wl-inv-name">Company</label><input autoComplete="off" className="auth-input" id="wl-inv-name" maxLength={120} onChange={(event) => setName(event.target.value)} type="text" value={name} /></div>
        <div className="wl-field"><label className="auth-label" htmlFor="wl-inv-mail">Email of one person there</label><input autoComplete="off" className="auth-input" id="wl-inv-mail" maxLength={254} onChange={(event) => setEmail(event.target.value)} type="email" value={email} /></div>
        <div className="wl-field"><label className="auth-label" htmlFor="wl-inv-does">What they do</label><input autoComplete="off" className="auth-input" id="wl-inv-does" maxLength={200} onChange={(event) => setDoes(event.target.value)} type="text" value={does} /></div>
      </div>
      {sides.length > 1 ? <fieldset className="wl-sides"><legend className="auth-label">What they are on this job</legend>{sides.map((key) => <label className="wl-side" key={key}><input checked={side === key} name="wl-side" onChange={() => setSide(key)} type="radio" value={key} /><span><strong>{sideWords[key].label}</strong><small className="subtle">{sideWords[key].can}</small></span></label>)}</fieldset> : <p className="subtle">{sideWords.supplier.can} The other companies on the job don't see who your supplier is, only the one running it does.</p>}
      <div className="client-control-row"><button className="wide-btn" disabled={busy} type="submit"><UserPlus size={18} /> {busy ? "Making the link..." : "Make an invitation link"}</button><button className="icon-btn" disabled={busy} onClick={onClose} type="button">Close</button></div>
    </form>
  );
}
