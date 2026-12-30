import { useCallback, useEffect, useState } from "react";
import { ArrowRight, CreditCard } from "lucide-react";
import { payStep } from "../../lib/planPayment";
import { supabase } from "../../lib/supabaseClient";
import type { LinkMe } from "../../lib/webLink";
import type { LinkAnswer, LinkApi } from "../../lib/webLinkApi";
import { askProblem, jobsWords, linkPayHref, onDay, planNow, planSizes, planStep, readJobs, type LinkPlan } from "../../lib/webLinkPlan";
import { GoLink } from "./linkParts";

const openedKey = (offered: string) => `nxq-link-pay-${offered}`; // one offer: a new one starts fresh
const wasOpened = (offered: string) => { try { return window.localStorage.getItem(openedKey(offered)) === "yes"; } catch { return false; } };
const keepOpened = (offered: string, yes: boolean) => { try { if (yes) window.localStorage.setItem(openedKey(offered), "yes"); else window.localStorage.removeItem(openedKey(offered)); } catch { /* the button below works without it */ } };

/** Buying Web Link: how many jobs, our answer, paying, stopping. A price is never on this page by itself, only inside our answer. */
export function LinkPlanPage({ api, me, onMe }: { api: LinkApi; me: LinkMe; onMe: () => Promise<void> }) {
  const lead = me.me?.role === "lead";
  const [plan, setPlan] = useState<LinkPlan | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [size, setSize] = useState("");
  const [more, setMore] = useState("");
  const [note, setNote] = useState("");
  const [changing, setChanging] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [opened, setOpened] = useState(false);
  const [error, setError] = useState("");
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  const take = useCallback((next: LinkPlan) => { setPlan(next); setOpened(next.offer ? wasOpened(next.offer.at) : false); }, []);
  const load = useCallback(async () => { if (!lead) return; const found = await api.plan(); if (found.ok) { take(found.value); setError(""); } else setError(found.message); }, [api, lead, take]);
  useEffect(() => {
    void load();
    void supabase?.auth.getSession().then(({ data }) => setEmail(data.session?.user.email ?? null));
    const back = () => { if (document.visibilityState === "visible") void load(); }; // back from the payment page, or a day later
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [load]);

  async function run(work: Promise<LinkAnswer<LinkPlan>>, words: string) {
    setBusy(true); setError(""); setSaid("");
    const answer = await work;
    if (answer.ok) { take(answer.value); setChanging(false); setStopping(false); setSaid(words); await onMe(); }
    else { setError(answer.message); if (answer.hint === "link_changed") { const now = await api.plan(); if (now.ok) take(now.value); } }
    setBusy(false);
  }
  const title = <div className="panel-title"><CreditCard size={22} /><div><h1>Your plan</h1><p className="subtle">{plan ? planNow(plan) : "How many jobs you can run at the same time."}</p></div></div>;
  if (!lead) return <section className="portal-shell">{title}<p className="notice-card">Only a lead of {me.company?.name} sees the plan and the price. Ask one of them.</p></section>;
  if (!plan) return <section className="portal-shell">{title}{error ? <div className="auth-error" role="alert">{error} <button className="icon-btn" onClick={() => void load()} type="button">Try again</button></div> : <div className="empty-state" role="status">Loading…</div>}</section>;

  const step = planStep(plan), offer = plan.offer, href = linkPayHref(plan, email);
  const pay = payStep({ opened, said: false, dismissed: "" }, plan.said_paid_at);
  const choosing = step === "none" || changing;
  const jobs = size === "more" ? readJobs(more) : size ? Number(size) : null;
  const open = (yes: boolean) => { if (offer) { keepOpened(offer.at, yes); setOpened(yes); } };
  function ask(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const wrong = askProblem(jobs, plan?.jobs_allowed ?? 0);
    if (wrong || !jobs) { setSaid(""); setError(wrong); return; }
    void run(api.askPlan(jobs, note.trim()), "Sent. Our answer shows up on this page.");
  }
  function change() { const asked = plan?.asked; setSize(!asked ? "" : planSizes.some((n) => n === asked.jobs) ? String(asked.jobs) : "more"); setMore(asked ? String(asked.jobs) : ""); setNote(asked?.note ?? ""); setChanging(true); }

  return (
    <section className="portal-shell">
      {title}
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      <div aria-live="polite" className="wl-said" role="status">{said ? <div className="auth-success">{said}</div> : null}</div>
      {plan.stop_asked_at ? (
        <section className="panel panel-wide wl-ask" data-testid="wl-stopping"><h2>You asked us to stop your plan</h2>
          <p>Since {onDay(plan.stop_asked_at)}. We end the monthly payment and then the plan. The jobs you run stay open until you mark them as done.</p>
          <div className="client-control-row"><button className="icon-btn" disabled={busy} onClick={() => void run(api.stopPlan(false), "Good to have you. Your plan goes on.")} type="button">Keep my plan after all</button></div></section>
      ) : null}
      {step === "asked" && plan.asked && !changing ? (
        <section className="panel panel-wide wl-ask" data-testid="wl-asked"><h2>You asked for {jobsWords(plan.asked.jobs)}</h2>
          <p>Since {onDay(plan.asked.at)}. A person reads it and answers here with the price. Nothing starts and nothing costs money before you say yes.</p>
          {plan.asked.note ? <p className="wl-own">{plan.asked.note}</p> : null}
          <div className="client-control-row"><button className="icon-btn" disabled={busy} onClick={change} type="button">Change it</button><button className="icon-btn" disabled={busy} onClick={() => void run(api.takeBack(), "Taken back.")} type="button">Take it back</button></div></section>
      ) : null}
      {step === "offer" && offer && !changing ? (
        <section className="panel panel-wide wl-ask" data-testid="wl-offer"><h2>Our offer for {jobsWords(offer.jobs)} at the same time</h2>
          <p className="wl-own">{offer.words}</p>
          {plan.jobs_allowed && href ? <p>This takes the place of your plan for {jobsWords(plan.jobs_allowed)}. We end that payment when the new one arrives.</p> : null}
          {pay === "opened" && href ? <p role="status"><strong>Did your payment go through?</strong> If you paid, tell us below. Don't pay a second time.</p> : null}
          {href ? null : <p>Pay the way the answer says, then tell us here.</p>}
          <div className="client-control-row">
            {href && pay === "pay" ? <a className="wide-btn" data-testid="wl-pay" href={href} onAuxClick={() => open(true)} onClick={() => open(true)} rel="noopener noreferrer" target="_blank"><CreditCard aria-hidden="true" size={16} /> Go to the payment page</a> : null}
            <button className={href && pay === "pay" ? "icon-btn" : "wide-btn"} disabled={busy} onClick={() => void run(api.saidPaid(offer.at), "Thank you. We check it and open your jobs.")} type="button">I have paid</button>
            {pay === "opened" && href ? <button className="icon-btn" disabled={busy} onClick={() => open(false)} type="button">I did not finish paying</button> : null}
            <button className="icon-btn" disabled={busy} onClick={change} type="button">Ask for something else</button>
            <button className="icon-btn" disabled={busy} onClick={() => void run(api.takeBack(), "Okay. You can ask again any time.")} type="button">No, thank you</button>
          </div></section>
      ) : null}
      {step === "paid" && offer ? (
        <section className="panel panel-wide wl-ask" data-testid="wl-paid"><h2>We are checking your payment</h2>
          <p>You told us you paid for {jobsWords(offer.jobs)}. A person checks it and opens your jobs. There is nothing more to pay right now.</p>
          <div className="client-control-row"><button className="icon-btn" disabled={busy} onClick={() => { open(false); void run(api.takeBack(), "Okay, not paid yet. The offer is still here."); }} type="button">I did not finish paying</button></div></section>
      ) : null}
      {choosing ? (
        <form className="panel panel-wide wl-form" data-testid="wl-choose" noValidate onSubmit={ask}>
          <h2>{plan.jobs_allowed ? "Change how many jobs" : "Run your own jobs"}</h2>
          <fieldset className="wl-sizes"><legend>How many at the same time?</legend>
            {planSizes.map((n) => <label className="wl-size" key={n}><input checked={size === String(n)} name="wl-size" onChange={() => setSize(String(n))} type="radio" value={n} /><span><strong>Up to {n} jobs</strong><small>{n === planSizes[0] ? "A few sites at once" : "Many sites, several teams"}</small></span></label>)}
            <label className="wl-size"><input checked={size === "more"} name="wl-size" onChange={() => setSize("more")} type="radio" value="more" /><span><strong>Another number</strong><small>One job, or a big company with many</small></span></label>
          </fieldset>
          {size === "more" ? <div className="wl-field"><label className="auth-label" htmlFor="wl-more">How many jobs</label><input autoComplete="off" className="auth-input" id="wl-more" inputMode="numeric" maxLength={4} onChange={(event) => setMore(event.target.value)} type="text" value={more} /></div> : null}
          <div className="wl-field"><label className="auth-label" htmlFor="wl-note">What should we know? (you can leave this empty)</label><textarea className="auth-input" id="wl-note" maxLength={600} onChange={(event) => setNote(event.target.value)} rows={3} value={note} /></div>
          <p className="subtle">Everyone you invite joins for free, however many companies are on a job. You don't need a website from us. We answer here with the price, and we can see your email address{email ? ` (${email})` : ""} to reach you.</p>
          <div className="client-control-row"><button className="wide-btn" disabled={busy} type="submit">{busy ? "One moment..." : "Ask for the price"} <ArrowRight size={18} /></button>{changing ? <button className="icon-btn" disabled={busy} onClick={() => { setChanging(false); setError(""); }} type="button">Leave it as it is</button> : null}</div>
        </form>
      ) : null}
      {plan.jobs_allowed && !plan.stop_asked_at && !changing ? (
        <section className="panel panel-wide wl-ask" data-testid="wl-stop"><h2>Stop your plan</h2>
          {stopping ? <><p>We end the monthly payment. The jobs you run stay open for everybody on them until you mark them as done. You can't start a new one.</p>
            <div className="client-control-row"><button className="wide-btn" disabled={busy} onClick={() => void run(api.stopPlan(true), "We got it. We end the payment and your plan.")} type="button">Yes, stop my plan</button><button className="icon-btn" disabled={busy} onClick={() => setStopping(false)} type="button">Keep it</button></div></>
            : <><p className="subtle">You can stop any time. What is on your jobs is not deleted.</p><div className="client-control-row"><button className="icon-btn" onClick={() => setStopping(true)} type="button">I want to stop</button></div></>}
        </section>
      ) : null}
      {!plan.jobs_allowed && step === "none" ? <p className="subtle">Only invited to somebody else's job? Then you don't need a plan. <GoLink to="/link">Go to your jobs</GoLink></p> : null}
    </section>
  );
}
