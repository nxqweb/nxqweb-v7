import { useEffect, useMemo, useRef, useState } from "react";
import { BookingFrame, BookingServiceChoices } from "../components/BookingFrame";
import { BookingManage } from "../components/BookingManage";
import { checkBookingRequest, friendlyBookingError, newIdempotencyKey, timeZoneWords, type BookingFieldErrors } from "../lib/bookingForm";
import { generateSlots } from "../lib/bookingTime";
import type { BookingPage, PublicBookingGateway } from "../lib/bookingGateway";
import { freeTimeWindows, keepFreeSlots } from "../lib/bookingFree";
import { chosenPersonKey, type PersonChoice } from "../lib/bookingPeopleRules";
import type { BookingLook } from "../lib/bookingLook";
import { bookingConfirmation, type BookingConfirmation } from "../lib/bookingConfirmation";

// The public "request an appointment" page (/book/<slug>). It sends a REQUEST: nothing is confirmed or paid. The business answers itself (with draft 72 the visitor gets an email then).
// ticket: only on a client's website that also has a shop. The visitor can put the time on one ticket with the things they buy and give their details once, at the checkout.
export type BookingTicket = { times: number; checkout: string; shop: string; add: (time: { id: string; serviceKey: string; serviceName: string; startIso: string; timeZone: string; staffKey: string; personName: string }) => string };
export function PublicBooking({ slug, gateway, ticket }: { slug: string; gateway: PublicBookingGateway | null; ticket?: BookingTicket }) {
  const [page, setPage] = useState<BookingPage | null>(null);
  const [look, setLook] = useState<BookingLook | null>(null); // the client's own colors and layout; null = the standard page
  const [state, setState] = useState<"loading" | "ready" | "closed" | "failed">("loading");
  const [loadTry, setLoadTry] = useState(0); // bumped by "Try again"
  const [serviceKey, setServiceKey] = useState("");
  const [emailsAnswers, setEmailsAnswers] = useState(false);
  const [people, setPeople] = useState<PersonChoice[]>([]);
  const [picked, setPicked] = useState(""); // "" = anyone
  const [dayKey, setDayKey] = useState("");
  const [startIso, setStartIso] = useState("");
  const [freeSet, setFreeSet] = useState<ReadonlySet<number> | null>(null); // null = no server list (not switched on, or it could not be loaded): nothing is hidden
  const [form, setForm] = useState({ name: "", email: "", phone: "", notes: "", website: "" });
  const [errors, setErrors] = useState<BookingFieldErrors>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ requestCode: string; confirmation: BookingConfirmation } | null>(null);
  const [checkNow, setCheckNow] = useState<{ code: string; email: string; nonce: number } | null>(null);
  const [copied, setCopied] = useState(false);
  const [ticketNote, setTicketNote] = useState("");
  const keyRef = useRef(newIdempotencyKey());
  const [nowMs, setNowMs] = useState(() => Date.now());
  const doneRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (page?.displayName) document.title = `Book with ${page.displayName}`; }, [page?.displayName]); // the visitor's tab shows the business, not the platform
  useEffect(() => { if (done) doneRef.current?.focus(); }, [done]); // the form disappears on success, so keyboard and screen-reader users land on the confirmation

  useEffect(() => {
    let alive = true;
    setState("loading"); setPage(null); setPeople([]); setPicked(""); setDone(null); setServiceKey(""); setDayKey(""); setStartIso(""); setError(""); setErrors({}); setNowMs(Date.now()); setLook(null); setEmailsAnswers(false);
    (async () => {
      if (!gateway) { setState("closed"); return; }
      try {
        // The look is asked for at the same time and is never allowed to stop the page: if it cannot be read, visitors get the standard look.
        const [loaded, ownLook] = await Promise.all([gateway.loadPage(slug), gateway.look?.(slug).catch(() => null) ?? null]);
        if (!alive) return;
        if (!loaded || loaded.services.length === 0) { setState("closed"); return; }
        setPage(loaded); setLook(ownLook);
        // the people list is optional: if it cannot be read the page works exactly as before ("anyone")
        void gateway.people?.(slug).then((list) => { if (alive) setPeople(list); }, () => undefined);
        void gateway.emails?.(slug).then((yes) => { if (alive) setEmailsAnswers(yes); }, () => undefined);
        setServiceKey(loaded.services.length === 1 ? loaded.services[0].serviceKey : ""); setState("ready");
      } catch { if (alive) setState("failed"); } // a bad connection is not a closed page
    })();
    return () => { alive = false; };
  }, [gateway, slug, loadTry]);

  const staffKey = chosenPersonKey(picked, people);
  const service = page?.services.find((s) => s.serviceKey === serviceKey) ?? null;
  const allDays = useMemo(() => (page && service ? generateSlots({ hours: page.hours, durationMinutes: service.durationMinutes, timeZone: page.timezone, nowMs, minimumLeadMinutes: page.minimumLeadMinutes, maximumAdvanceDays: page.maximumAdvanceDays, maxDays: 56 }) : []), [page, service, nowMs]);
  const days = useMemo(() => (freeSet ? keepFreeSlots(allDays, freeSet) : allDays), [allDays, freeSet]);
  const day = days.find((d) => d.dateKey === dayKey) ?? null;
  // A time picked a moment before the server list arrived may turn out to be taken: clear it so the visitor chooses again.
  useEffect(() => { if (startIso && freeSet && !freeSet.has(Date.parse(startIso))) setStartIso(""); }, [freeSet, startIso]);
  // When the server can list free times (migration 309), hide the times already taken by a confirmed appointment. If it cannot answer, nothing is hidden: this stays a request.
  const daySignature = allDays.map((d) => d.dateKey).join(",");
  const [freeTick, setFreeTick] = useState(0); // bumped after a refusal so the list of free times is read again
  useEffect(() => {
    setFreeSet(null);
    const free = gateway?.freeTimes;
    if (!free || !serviceKey || !daySignature) return;
    const windows = freeTimeWindows(daySignature.split(","));
    if (windows.length === 0) return;
    let alive = true;
    void Promise.all(windows.map((w) => free(slug, serviceKey, w.from, w.to, staffKey || undefined))).then((lists) => { if (alive) setFreeSet(new Set(lists.flat())); }).catch(() => { if (alive) setFreeSet(null); });
    return () => { alive = false; };
  }, [gateway, slug, serviceKey, staffKey, daySignature, freeTick]);

  const touch = () => { keyRef.current = newIdempotencyKey(); };
  function pickService(key: string) { touch(); setNowMs(Date.now()); setServiceKey(key); setDayKey(""); setStartIso(""); setErrors((e) => ({ ...e, service: undefined, time: undefined })); }
  function pickPerson(key: string) { touch(); setNowMs(Date.now()); setPicked(key); setDayKey(""); setStartIso(""); setErrors((e) => ({ ...e, time: undefined })); }
  function pickDay(key: string) { touch(); setNowMs(Date.now()); setDayKey(key); setStartIso(""); setErrors((e) => ({ ...e, time: undefined })); }
  const setField = (key: keyof typeof form, value: string) => { if (key !== "website") touch(); setForm((c) => ({ ...c, [key]: value })); if (key !== "website") setErrors((e) => ({ ...e, [key]: undefined, contact: key === "email" || key === "phone" ? undefined : e.contact })); };

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !gateway || !page) return;
    setError("");
    const problems = checkBookingRequest({ serviceKey, startIso, name: form.name, email: form.email, phone: form.phone, notes: form.notes });
    setErrors(problems);
    if (Object.keys(problems).length > 0) {
      setError("Please check the details marked below.");
      const first = (["service", "time", "name", "contact", "email", "phone", "notes"] as const).find((k) => problems[k]);
      const target = first === "contact" ? "email" : first === "time" ? (dayKey ? "time" : "day") : first;
      if (target) window.setTimeout(() => document.getElementById(`book-${target}`)?.focus(), 0);
      return;
    }
    setBusy(true);
    try {
      const result = await gateway.submit({ slug, serviceKey, startIso, name: form.name.trim(), email: form.email.trim(), phone: form.phone.trim(), notes: form.notes.trim(), idempotencyKey: keyRef.current, website: form.website, ...(staffKey ? { staffKey } : {}) });
      const personName = staffKey ? people.find((p) => p.staffKey === staffKey)?.displayName : undefined;
      setDone({ requestCode: result.requestCode, confirmation: bookingConfirmation({ businessName: page.displayName, serviceName: service?.name ?? "", startIso, timeZone: page.timezone, personName, email: form.email.trim(), emailsAnswers, canCheckOnline: Boolean(gateway.manage) }) });
      setCopied(false);
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : "";
      setError(friendlyBookingError(message));
      // The time was taken while the visitor filled in the form: clear the pick and read the free times again so the list is honest.
      if (/no longer available/i.test(message)) { setStartIso(""); setFreeTick((t) => t + 1); }
    }
    setBusy(false);
  }
  function putOnTicket() {
    if (!ticket || !page || !service || !startIso) return;
    const problem = ticket.add({ id: newIdempotencyKey(), serviceKey, serviceName: service.name, startIso, timeZone: page.timezone, staffKey, personName: people.find((p) => p.staffKey === staffKey)?.displayName ?? "" });
    setTicketNote(problem || `${service.name} is on your ticket. It is not sent yet: that happens at the checkout.`);
    if (!problem) { touch(); setStartIso(""); setDayKey(""); }
    window.setTimeout(() => document.getElementById("book-ticket")?.focus(), 0);
  }
  async function copyCode(code: string) {
    try { await navigator.clipboard.writeText(code); setCopied(true); } catch { setCopied(false); }
  }
  function another() { keyRef.current = newIdempotencyKey(); setNowMs(Date.now()); setDone(null); setCheckNow(null); setCopied(false); setStartIso(""); setDayKey(""); setForm({ name: "", email: "", phone: "", notes: "", website: "" }); setErrors({}); setError(""); }

  if (state === "loading") return <main className="nxq-page store-theme"><section className="portal-shell"><h1>Appointment requests</h1><div className="empty-state" role="status">Loading...</div></section></main>;
  if (state === "failed") return <main className="nxq-page store-theme"><section className="portal-shell"><h1>Appointment requests</h1><div className="empty-state" role="alert" data-testid="booking-load-failed"><p>This page did not load. It may just be the connection.</p><button className="wide-btn" type="button" onClick={() => setLoadTry((n) => n + 1)}>Try again</button></div></section></main>;
  if (state === "closed" || !page) return <main className="nxq-page store-theme"><section className="portal-shell"><h1>Appointment requests</h1><div className="empty-state" role="status" data-testid="booking-closed">This booking page is not open right now. If someone sent you this link, please contact them another way.</div></section></main>;

  const zoneName = timeZoneWords(page.timezone);
  return (
    <BookingFrame intro={page.intro} look={look} name={page.displayName}>
      {done ? (
        <section className="panel panel-wide" data-testid="booking-done" role="status">
          <h2 ref={doneRef} tabIndex={-1}>Request sent</h2>
          <p>Thank you! <strong>{page.displayName}</strong> has your request.</p>
          <dl className="booking-summary" data-testid="booking-summary">
            {done.confirmation.summary.map((row) => <div key={row.label}><dt>{row.label}</dt><dd>{row.value}</dd></div>)}
            <div><dt>Request code</dt><dd><strong data-testid="booking-code">{done.requestCode}</strong> <button className="icon-btn" type="button" onClick={() => void copyCode(done.requestCode)}>{copied ? "Copied" : "Copy code"}</button></dd></div>
          </dl>
          <h3>What happens next</h3>
          <ol data-testid="booking-next-steps">{done.confirmation.nextSteps.map((step) => <li key={step}>{step}</li>)}</ol>
          <p className="subtle">This is a <strong>request</strong>, not a confirmed appointment. {done.confirmation.noEmailNote}</p>
          <div className="client-control-row">
            {done.confirmation.checkEmail ? <button className="wide-btn" type="button" onClick={() => setCheckNow({ code: done.requestCode, email: done.confirmation.checkEmail ?? "", nonce: Date.now() })}>Check my status</button> : null}
            <button className="icon-btn" type="button" onClick={another}>Send another request</button>
          </div>
        </section>
      ) : (
        <form className="panel panel-wide booking-form" onSubmit={(event) => void submit(event)} noValidate data-testid="booking-form">
          {error ? <div className="auth-error" role="alert">{error}</div> : null}
          {ticket && (ticket.times > 0 || ticketNote) ? <div className="notice-card ticket-bar" id="book-ticket" tabIndex={-1} role="status" data-testid="book-ticket">
            <p>{ticketNote || `You have ${ticket.times} ${ticket.times === 1 ? "time" : "times"} on your ticket.`}</p>
            <div className="client-control-row"><a className="wide-btn" href={ticket.checkout}>Go to checkout</a><a className="icon-btn" href={ticket.shop}>Look in the shop</a></div>
          </div> : null}
          <p className="subtle">Pick a service and a time that works for you. Times are in the business's time zone ({zoneName}). {page.displayName} will confirm with you directly.</p>

          {look ? <BookingServiceChoices describedBy={errors.service ? "err-service" : undefined} invalid={Boolean(errors.service)} onPick={pickService} services={page.services} value={serviceKey} /> : <>
          <label className="auth-label" htmlFor="book-service"><span>Service</span></label>
          <select id="book-service" className="auth-input" value={serviceKey} onChange={(e) => pickService(e.target.value)} aria-invalid={Boolean(errors.service)} aria-describedby={errors.service ? "err-service" : undefined}>
            <option value="">Choose a service...</option>
            {page.services.map((s) => <option key={s.serviceKey} value={s.serviceKey}>{s.name} ({s.durationMinutes} min)</option>)}
          </select>
          </>}
          {errors.service ? <p className="field-error" id="err-service" role="alert">{errors.service}</p> : null}

          {people.length > 0 ? <>
            <label className="auth-label" htmlFor="book-person"><span>Who would you like to see?</span></label>
            <select id="book-person" className="auth-input" value={staffKey} onChange={(e) => pickPerson(e.target.value)}>
              <option value="">Anyone</option>
              {people.map((p) => <option key={p.staffKey} value={p.staffKey}>{p.displayName}</option>)}
            </select>
          </> : null}

          {service ? <>
            <label className="auth-label" htmlFor="book-day"><span>Day</span></label>
            {days.length === 0 ? <p className="subtle" role="status" data-testid="booking-no-times">There are no open times in the next 8 weeks. Please contact {page.displayName} directly.</p> : <>
              <select id="book-day" className="auth-input" value={dayKey} onChange={(e) => pickDay(e.target.value)} aria-invalid={Boolean(errors.time) && !dayKey}>
                <option value="">Choose a day...</option>
                {days.map((d) => <option key={d.dateKey} value={d.dateKey}>{d.label}</option>)}
              </select>
              {day ? <fieldset className="booking-times" aria-describedby={errors.time ? "err-time" : undefined}>
                <legend>Time on {day.label}</legend>
                <div className="booking-slots">
                  {day.slots.map((s, index) => (
                    <label key={s.startIso} className={`booking-slot${startIso === s.startIso ? " is-picked" : ""}`}>
                      <input id={index === 0 ? "book-time" : undefined} type="radio" name="book-slot" value={s.startIso} checked={startIso === s.startIso} onChange={() => { touch(); setStartIso(s.startIso); setErrors((e) => ({ ...e, time: undefined })); }} />
                      <span>{s.label}</span>
                    </label>
                  ))}
                </div>
              </fieldset> : null}
              {ticket && startIso ? <div className="ticket-offer" data-testid="ticket-offer">
                <p><strong>Getting something from the shop too?</strong> Put this time on your ticket and give your details once, at the checkout.</p>
                <button className="icon-btn" type="button" onClick={putOnTicket}>Add to my ticket</button>
              </div> : null}
              {errors.time ? <p className="field-error" id="err-time" role="alert">{errors.time}</p> : null}
            </>}
          </> : null}

          <label className="auth-label" htmlFor="book-name"><span>Your name</span></label>
          <input id="book-name" className="auth-input" autoComplete="name" maxLength={120} value={form.name} onChange={(e) => setField("name", e.target.value)} aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? "err-name" : undefined} />
          {errors.name ? <p className="field-error" id="err-name" role="alert">{errors.name}</p> : null}
          <label className="auth-label" htmlFor="book-email"><span>Email</span></label>
          <input id="book-email" className="auth-input" type="email" inputMode="email" autoComplete="email" maxLength={254} value={form.email} onChange={(e) => setField("email", e.target.value)} aria-invalid={Boolean(errors.email || errors.contact)} aria-describedby={errors.email ? "err-email" : errors.contact ? "err-contact" : undefined} />
          {errors.email ? <p className="field-error" id="err-email" role="alert">{errors.email}</p> : null}
          <label className="auth-label" htmlFor="book-phone"><span>Phone (email or phone is needed)</span></label>
          <input id="book-phone" className="auth-input" type="tel" inputMode="tel" autoComplete="tel" maxLength={40} value={form.phone} onChange={(e) => setField("phone", e.target.value)} aria-invalid={Boolean(errors.phone || errors.contact)} aria-describedby={errors.phone ? "err-phone" : errors.contact ? "err-contact" : undefined} />
          {errors.phone ? <p className="field-error" id="err-phone" role="alert">{errors.phone}</p> : null}
          {errors.contact ? <p className="field-error" id="err-contact" role="alert">{errors.contact}</p> : null}
          <label className="auth-label" htmlFor="book-notes"><span>Anything we should know? (optional)</span></label>
          <textarea id="book-notes" className="auth-input" rows={3} maxLength={1000} value={form.notes} onChange={(e) => setField("notes", e.target.value)} aria-invalid={Boolean(errors.notes)} aria-describedby={errors.notes ? "err-notes" : undefined} />
          {errors.notes ? <p className="field-error" id="err-notes" role="alert">{errors.notes}</p> : null}

          {/* A field real visitors never see or fill in: a simple trap for bots. */}
          <div className="booking-hp" aria-hidden="true" inert><label>Leave this empty<input tabIndex={-1} autoComplete="off" name="nxq_extra_field" value={form.website} onChange={(e) => setField("website", e.target.value)} /></label></div>

          {page.cancellationPolicy ? <p className="subtle" data-testid="booking-policy"><strong>Cancellation:</strong> {page.cancellationPolicy}</p> : null}
          <p className="subtle">Your name and contact details go to {page.displayName} so they can reply. Nothing is charged.</p>
          <p className="subtle" data-testid="booking-privacy">This is a request, not a confirmed appointment. Your name and contact details go to {page.displayName} so they can reply. They are kept until the business deletes the request. See our <a href="/privacy">Privacy page</a>.</p>
          <button className="wide-btn" type="submit" disabled={busy}>{busy ? "Sending..." : "Send request"}</button>
        </form>
      )}

      {gateway?.manage ? <BookingManage api={gateway.manage} slug={slug} prefill={checkNow} /> : null}
    </BookingFrame>
  );
}
