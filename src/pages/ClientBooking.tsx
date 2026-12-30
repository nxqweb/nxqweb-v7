import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, CalendarCheck, Copy, ExternalLink, Trash2 } from "lucide-react";
import { appConfig } from "../lib/appConfig";
import { serviceKeyFromName, startingTimeZone, timeZoneOptions, timeZoneWords, weekdayDisplayOrder, weekdayNames } from "../lib/bookingForm";
import { defaultDay, draftToHours, hoursProblem, hoursToDraft, splitForBreak, type DayDraft } from "../lib/bookingHours";
import { noticeMinutes, noticeParts, noticeUnits, type NoticeUnit } from "../lib/bookingNotice";
import { formatSlot, isValidTimeZone, type HoursPeriod } from "../lib/bookingTime";
import { BookingCustomerEmails } from "../components/BookingCustomerEmails";
import { BookingLookCard } from "../components/BookingLookCard";
import { BookingParallelSlots } from "../components/BookingParallelSlots";
import { BookingStaffList } from "../components/BookingStaffList";
import { appointmentForRequest, friendlyAppointmentError, groupAppointmentsByDay, splitAppointments, type AppointmentRow, type VisitOutcome } from "../lib/bookingAppointments";
import { BookingAppointmentItem } from "../components/BookingAppointmentItem";
import { PlacePick } from "../components/PlacePick";
import { isMainLogin, mayChange } from "../lib/staffAccess";
import { customerHearsIt, type CustomerEmails } from "../lib/bookingEmails";
import { bookingStatusLabel, emptyBookingSetup, friendlyOwnerBookingError, type BookingRequestRow, type BookingRequestStatus, type BookingSetup, type OwnerBookingGateway } from "../lib/bookingGateway";

// Request-only booking for the business: set up the page, then answer the requests that come in. Nothing here confirms, charges or messages anyone.
export function ClientBooking({ gateway }: { gateway: OwnerBookingGateway | null }) {
  const [setup, setSetup] = useState<BookingSetup>(emptyBookingSetup);
  const [requests, setRequests] = useState<BookingRequestRow[]>([]);
  const [filter, setFilter] = useState<BookingRequestStatus | "">("");
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState(""); const [unread, setUnread] = useState(false); // the settings could not be read: never offer "Set up booking" then, it may be set up already
  const [noBusiness, setNoBusiness] = useState(false);
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<number | undefined>(undefined);
  const [zone, setZone] = useState(() => startingTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone));
  const [page, setPage] = useState({ displayName: "", intro: "", publicSlug: "", timezone: "America/Los_Angeles", lead: "2", leadUnit: "hours" as NoticeUnit, advance: "90", policy: "" });
  const [service, setService] = useState({ name: "", minutes: "60" });
  const [editing, setEditing] = useState<{ key: string; name: string; minutes: string } | null>(null);
  // Who asked for what, kept for every request seen on this page, so an appointment keeps its name when the list below is filtered.
  const [people, setPeople] = useState<Record<string, { who: string; service: string; staff: string; email: string }>>({});
  const [days, setDays] = useState<DayDraft[]>(() => Array.from({ length: 7 }, () => ({ ...defaultDay })));
  const [extras, setExtras] = useState<HoursPeriod[]>([]);
  const [emails, setEmails] = useState<CustomerEmails | null>(null); // null = not in the database yet (draft 72)
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [readAt, setReadAt] = useState(0); // when the appointments were read: what counts as past
  const [appointments, setAppointments] = useState<AppointmentRow[]>([]); // only used when confirmed appointments are switched on (migration 308)

  // Always shows the latest saved state. The page-settings form and the hours editor are only refreshed when asked (right after THEY were saved or on first load),
  // so something typed in one section is never wiped by saving or clicking in another.
  const adopt = useCallback((next: BookingSetup, refresh: { settings?: boolean; hours?: boolean } = {}) => {
    setSetup(next);
    if (refresh.settings) setPage({ displayName: next.displayName, intro: next.intro, publicSlug: next.publicSlug, timezone: next.timezone, lead: noticeParts(next.minimumLeadMinutes).amount, leadUnit: noticeParts(next.minimumLeadMinutes).unit, advance: String(next.maximumAdvanceDays), policy: next.cancellationPolicy });
    if (refresh.hours) { const draft = hoursToDraft(next.hours); setDays(draft.days); setExtras(draft.extras); }
  }, []);
  const requestSeq = useRef(0);
  const loadRequests = useCallback(async (status: BookingRequestStatus | "") => {
    if (!gateway) return;
    const mine = ++requestSeq.current; // a slower, older answer must never replace a newer one
    try { const rows = await gateway.listRequests(status); setPeople((seen) => ({ ...seen, ...Object.fromEntries(rows.map((r) => [r.id, { who: r.contactName, service: r.serviceName, staff: r.staffName ?? "", email: r.contactEmail }])) })); if (mine === requestSeq.current) setRequests(rows); }
    catch { if (mine === requestSeq.current) setError("Your requests could not be loaded right now. Please try again shortly."); }
  }, [gateway]);
  const appointmentsApi = gateway?.appointments;
  const hears = (email: string) => customerHearsIt(emails, email);
  const emailing = Boolean(emails?.on && emails.working);
  const loadAppointments = useCallback(async () => {
    if (!appointmentsApi) return;
    const from = new Date(Date.now() - 8 * 86400000).toISOString(); const to = new Date(Date.now() + 90 * 86400000).toISOString();
    try { const rows = await appointmentsApi.listAppointments(from, to); setReadAt(Date.now()); setAppointments(rows); } catch { setError("Your confirmed appointments could not be loaded right now. Please try again shortly."); }
  }, [appointmentsApi]);
  useEffect(() => { void loadAppointments(); }, [loadAppointments]);
  const hasWorkspace = setup.hasWorkspace;
  useEffect(() => {
    if (!hasWorkspace) return;
    let live = true;
    void gateway?.emails?.load().then((found) => { if (live) setEmails(found); }, () => undefined);
    return () => { live = false; };
  }, [gateway, hasWorkspace]);
  // A page without a name yet starts with the name of the business. It is only filled in, the client still saves it, and anything typed meanwhile stays.
  const nameless = hasWorkspace && !setup.displayName && isMainLogin();
  useEffect(() => {
    if (!nameless) return;
    let live = true;
    void gateway?.businessName?.().then((name) => { if (live && name) setPage((c) => (c.displayName.trim() ? c : { ...c, displayName: name.slice(0, 80) })); }, () => undefined);
    return () => { live = false; };
  }, [gateway, nameless]);
  useEffect(() => {
    (async () => {
      if (!gateway) { setLoaded(true); return; }
      try { const next = await gateway.load(); adopt(next, { settings: true, hours: true }); if (next.hasWorkspace) await loadRequests(""); }
      catch (e) {
        // An account with no business behind it (for example the owner's own login) cannot have a booking page: say so instead of "try again".
        if (/Client workspace not found/i.test(String((e as Error)?.message ?? e))) setNoBusiness(true);
        else { setUnread(true); setError("Your booking settings could not be loaded right now. Please try again shortly."); }
      }
      setLoaded(true);
    })();
    return () => window.clearTimeout(copiedTimer.current);
  }, [gateway, adopt, loadRequests]);

  async function run(key: string, work: () => Promise<void>, message: string, mapError: (text: string) => string = friendlyOwnerBookingError) {
    if (busy) return;
    setBusy(key); setError(""); setNotice("");
    try { await work(); if (message) setNotice(message); } catch (failure) { setError(mapError(failure instanceof Error ? failure.message : "")); }
    setBusy("");
  }

  const publicUrl = setup.publicSlug ? `${window.location.origin}/book/${setup.publicSlug}` : "";
  async function copyLink() {
    try { await navigator.clipboard.writeText(publicUrl); setCopied(true); window.clearTimeout(copiedTimer.current); copiedTimer.current = window.setTimeout(() => setCopied(false), 2500); }
    catch { setError("Could not copy automatically. Select the link and copy it by hand."); }
  }

  function saveSettings() {
    const lead = noticeMinutes(page.lead, page.leadUnit); const advance = Number(page.advance);
    if (lead === null) { setError("Minimum notice must be between 0 and 30 days."); return; }
    if (!Number.isInteger(advance) || advance < 1 || advance > 365) { setError("How far ahead people can ask must be between 1 and 365 days."); return; }
    if (!isValidTimeZone(page.timezone)) { setError("Choose a valid time zone."); return; }
    if (setup.displayName && !page.displayName.trim()) { setError("Your page needs a name. Type one before saving."); return; }
    if (setup.publicSlug && !page.publicSlug.trim()) { setError("Your page needs an address. Type one before saving."); return; }
    void run("settings", async () => adopt(await gateway!.saveSettings({ displayName: page.displayName, intro: page.intro, timezone: page.timezone, minimumLeadMinutes: lead, maximumAdvanceDays: advance, cancellationPolicy: page.policy, publicSlug: page.publicSlug.trim().toLowerCase() }), { settings: true }), "Saved.");
  }
  function addService() {
    const minutes = Number(service.minutes);
    if (service.name.trim().length < 2) { setError("Give the service a name (at least 2 characters)."); return; }
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 480) { setError("A service must last between 5 minutes and 8 hours."); return; }
    void run("service", async () => { adopt(await gateway!.saveService({ serviceKey: serviceKeyFromName(service.name, setup.services.map((s) => s.serviceKey)), name: service.name.trim(), durationMinutes: minutes, active: true })); setService({ name: "", minutes: "60" }); }, "Service added.");
  }
  function saveServiceEdit() {
    if (!editing) return;
    const found = setup.services.find((s) => s.serviceKey === editing.key); const minutes = Number(editing.minutes);
    if (!found) { setEditing(null); return; }
    if (editing.name.trim().length < 2) { setError("Give the service a name (at least 2 characters)."); return; }
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 480) { setError("A service must last between 5 minutes and 8 hours."); return; }
    void run("service", async () => { adopt(await gateway!.saveService({ serviceKey: editing.key, name: editing.name.trim(), durationMinutes: minutes, active: found.active })); setEditing(null); }, "Service saved. Requests you already have keep their time.");
  }
  function addBreak(weekday: number) {
    const split = splitForBreak(days[weekday]);
    if (!split) { setError(`${weekdayNames[weekday]} is too short for a break.`); return; }
    setDays((c) => c.map((d, i) => (i === weekday ? split.first : d)));
    setExtras((c) => [...c, { weekday, ...split.second }]);
  }
  // Taking the break out joins the day again: it stays open until the last closing time.
  function removeBreak(weekday: number, index: number) {
    const gone = extras[index]; if (!gone) return;
    setDays((c) => c.map((d, i) => (i === weekday && gone.end > d.end ? { ...d, end: gone.end } : d)));
    setExtras((c) => c.filter((_, i) => i !== index));
  }
  function toggleService(key: string, active: boolean) {
    const found = setup.services.find((s) => s.serviceKey === key); if (!found) return;
    void run("service", async () => adopt(await gateway!.saveService({ serviceKey: key, name: found.name, durationMinutes: found.durationMinutes, active })), active ? "Service shown on your page." : "Service hidden from your page.");
  }
  function saveHours() {
    const problem = hoursProblem(days, extras);
    if (problem) { setError(problem); return; }
    void run("hours", async () => {
      const wasOn = setup.publicEnabled;
      const next = await gateway!.saveHours(draftToHours(days, extras));
      adopt(next, { hours: true });
      if (wasOn && !next.publicEnabled) { setNotice("Opening hours saved. Your booking page was turned off because it needs opening hours. Add hours and turn it on again."); }
      else setNotice("Opening hours saved.");
    }, "");
  }
  // Declining or cancelling a confirmed request also cancels its appointment and frees the time (migration 311, applied on staging), so ask first and reload the appointment list afterwards.
  function updateRequest(row: BookingRequestRow, status: BookingRequestStatus) {
    const frees = Boolean(appointmentsApi && appointmentForRequest(appointments, row.id)) && (status === "declined" || status === "cancelled");
    if (frees && !window.confirm(`${status === "declined" ? "Decline" : "Cancel"} ${row.contactName}'s request? Their confirmed appointment is cancelled too and the time becomes free again. ${hears(row.contactEmail) ? "They get an email about it." : "Terium Web does not message them, so tell them yourself."}`)) return;
    void run(`req-${row.id}`, async () => { await gateway!.updateRequest(row.id, status, notes[row.id] ?? row.ownerNote); await loadRequests(filter); if (frees) await loadAppointments(); adopt(await gateway!.load()); }, frees ? `Marked as ${bookingStatusLabel[status].toLowerCase()}. The appointment is cancelled and the time is free again.` : `Marked as ${bookingStatusLabel[status].toLowerCase()}.`);
  }
  // Confirming blocks that time for everyone else and cannot overlap another confirmed appointment (the database refuses it). With draft 72 the customer gets an email about it.
  function confirmRequest(row: BookingRequestRow) {
    if (!appointmentsApi) return;
    const when = Number.isNaN(Date.parse(row.requestedStartAt)) ? "that time" : formatSlot(Date.parse(row.requestedStartAt), row.timezone || setup.timezone, true);
    if (!window.confirm(`Confirm ${row.contactName} for ${when}? That time will be blocked on your calendar. ${hears(row.contactEmail) ? "They get an email about it." : "Terium Web does not message them, so tell them yourself."}`)) return;
    void run(`req-${row.id}`, async () => {
      await appointmentsApi.confirmRequest(row.id);
      await loadAppointments(); await loadRequests(filter);
      adopt(await gateway!.load());
    }, hears(row.contactEmail) ? "Confirmed. That time is now blocked. The customer gets an email in about three minutes." : "Confirmed. That time is now blocked. Tell the customer.", friendlyAppointmentError);
  }
  function cancelAppointment(appointment: AppointmentRow, who: string) {
    if (!appointmentsApi) return;
    if (!window.confirm(`Cancel the confirmed appointment for ${who} on ${formatSlot(appointment.startsAtMs, setup.timezone, true)}? The time becomes free again. ${hears(people[appointment.requestId ?? ""]?.email ?? "") ? "They get an email about it." : "Terium Web does not message them, so tell them yourself."}`)) return;
    void run(`appt-${appointment.id}`, async () => {
      await appointmentsApi.cancelAppointment(appointment.id);
      await loadAppointments(); await loadRequests(filter); // the request is cancelled with it (migration 355)
      adopt(await gateway!.load());
    }, "Appointment cancelled. The time is free again.", friendlyAppointmentError);
  }
  async function moveAppointment(appointment: AppointmentRow, startIso: string): Promise<boolean> {
    const move = appointmentsApi?.moveAppointment;
    if (!move) return false;
    let done = false;
    await run(`appt-${appointment.id}`, async () => {
      const { customerEmailed } = await move(appointment.id, startIso);
      done = true;
      setNotice(`Moved to ${formatSlot(Date.parse(startIso), setup.timezone, true)}. ${customerEmailed ? "The customer gets an email in about three minutes." : "Tell the customer the new time."}`);
      await loadAppointments(); await loadRequests(filter);
    }, "", friendlyAppointmentError);
    return done;
  }
  function markVisit(appointment: AppointmentRow, outcome: VisitOutcome) {
    const mark = appointmentsApi?.markVisit;
    if (mark) void run(`appt-${appointment.id}`, async () => { await mark(appointment.id, outcome); await loadAppointments(); }, outcome ? "Noted. Only you see this." : "Note taken away.", friendlyAppointmentError);
  }
  // Used for the times to come and for the past week.
  function appointmentItem(appointment: AppointmentRow) {
    const known = people[appointment.requestId ?? ""];
    const who = known?.who || "a customer whose request is not in your list";
    const followUp = may && canFollowUp;
    return <BookingAppointmentItem appointment={appointment} busy={Boolean(busy)} details={`${known?.service ? ` · ${known.service}` : ""}${known?.staff ? ` · with ${known.staff}` : ""}`} hears={hears(known?.email ?? "")} key={appointment.id} now={readAt} who={who} zone={setup.timezone}
      onCancel={may ? () => cancelAppointment(appointment, who) : undefined} onMove={followUp ? (startIso) => moveAppointment(appointment, startIso) : undefined} onVisit={followUp ? (outcome) => markVisit(appointment, outcome) : undefined} />;
  }
  function removeRequest(row: BookingRequestRow) {
    if (!window.confirm(`Delete this request from ${row.contactName}? Their name and contact details will be erased. This cannot be undone.`)) return;
    void run(`req-${row.id}`, async () => { await gateway!.deleteRequest(row.id); setPeople((seen) => Object.fromEntries(Object.entries(seen).filter(([id]) => id !== row.id))); await loadRequests(filter); adopt(await gateway!.load()); }, "Request deleted.");
  }

  const { canFollowUp, coming, past } = splitAppointments(appointments, readAt);
  const ready = setup.hasWorkspace;
  const main = isMainLogin(), may = mayChange("bookings"); // staff see requests and appointments; the page, services and hours stay with the main account
  // Booking is its own product (decision G1). Without it the screen says so instead of offering a setup button the database would refuse.
  const notInPlan = loaded && !unread && !noBusiness && !setup.available;
  return (
    <main className="nxq-page"><section className="portal-shell">
      <div className="panel-title panel-title-row">
        <div className="panel-title"><CalendarCheck size={22} /><div><h1>Appointment requests</h1><p className="subtle">Customers pick a time and send a request. You reply yourself. Nothing is confirmed or charged automatically.</p></div></div>
        <div className="client-control-row"><a className="icon-btn" href="/client"><ArrowLeft size={16} /> Portal</a>{gateway && ready ? <a className="icon-btn" href="/client/today"><CalendarCheck size={16} /> Today</a> : null}</div>
      </div>
      {!gateway ? <div className="empty-state" role="status" data-testid="booking-unavailable">This feature is not open yet. Check back soon.</div> : null}
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      {notice ? <div className="auth-success" role="status">{notice}</div> : null}
      {gateway && !loaded ? <div className="empty-state" role="status">Loading...</div> : null}

      {noBusiness ? <div className="empty-state" role="status" data-testid="booking-no-business">This account is not linked to a business, so it has no booking page. Sign in with your business account to set up appointment requests.</div> : null}

      {notInPlan ? (
        <section className="panel panel-wide" data-testid="booking-not-in-plan">
          <h2>Appointment requests are not part of your plan</h2>
          <p className="subtle">Online booking is a separate product. If you would like customers to request appointments from your website, contact us and we will add it to your account.</p>
          <a className="icon-btn" href={`mailto:${appConfig.supportEmail}?subject=${encodeURIComponent("Add online booking to my account")}`}>Contact us</a>
        </section>
      ) : null}

      {gateway && loaded && !unread && !ready && !noBusiness && !notInPlan && !main ? <div className="empty-state">Booking is not set up yet. The main account of the business does that.</div> : null}
      {gateway && loaded && !unread && !ready && !noBusiness && !notInPlan && main ? (
        <section className="panel panel-wide" data-testid="booking-start">
          <h2>Start taking appointment requests</h2>
          <p className="subtle">Choose your time zone. You can change everything later.</p>
          <label className="auth-label" htmlFor="start-zone"><span>Your time zone</span></label>
          <select id="start-zone" className="auth-input" value={zone} onChange={(e) => setZone(e.target.value)}>{timeZoneOptions(zone).map((z) => <option key={z.value} value={z.value}>{z.label}</option>)}</select>
          <button className="wide-btn" type="button" disabled={Boolean(busy)} onClick={() => void run("ensure", async () => { adopt(await gateway.ensure(zone), { settings: true, hours: true }); await loadRequests(""); }, "Booking is set up. Add your services and hours below.")}>{busy === "ensure" ? "Setting up..." : "Set up booking"}</button>
        </section>
      ) : null}

      {gateway && loaded && ready ? <>
        {main ? <section className="panel panel-wide" data-testid="booking-status">
          <h2>Your booking page is {setup.publicEnabled ? "on" : "off"}</h2>
          {setup.publicEnabled && publicUrl ? <>
            <label className="auth-label" htmlFor="book-link"><span>Link to share</span></label>
            <input id="book-link" className="auth-input" readOnly value={publicUrl} onFocus={(e) => e.currentTarget.select()} />
            <div className="review-actions">
              <button className="wide-btn" type="button" onClick={() => void copyLink()}><Copy size={16} /> {copied ? "Link copied" : "Copy link"}</button>
              <a className="icon-btn" href={publicUrl} target="_blank" rel="noopener noreferrer"><ExternalLink size={16} /> Open my page</a>
            </div>
            {!setup.services.some((x) => x.active) ? <p className="auth-error" role="status" data-testid="booking-no-active-service">Your page shows as closed to visitors until at least one service is shown. Show a service below.</p> : null}
          </> : <p className="subtle">Fill in the page name, address, a service and your hours below, then turn it on.</p>}
          <button className="icon-btn" type="button" disabled={Boolean(busy)} onClick={() => void run("public", async () => adopt(await gateway.setPublic(!setup.publicEnabled)), setup.publicEnabled ? "Your page is off. Visitors can no longer send requests." : "Your page is on. Share the link.")}>{setup.publicEnabled ? "Turn page off" : "Turn page on"}</button>
        </section> : null}

        {main ? <>
        {gateway.parallel ? <BookingParallelSlots api={gateway.parallel} /> : null}

        {gateway.emails && emails ? <BookingCustomerEmails api={gateway.emails} onChange={setEmails} value={emails} /> : null}

        {gateway.staff ? <BookingStaffList api={gateway.staff} /> : null}
        </> : null}

        {appointmentsApi ? (
          <section className="panel panel-wide" data-testid="booking-appointments" aria-labelledby="appt-title">
            <h2 id="appt-title">Confirmed appointments</h2>
            <p className="subtle">Times you confirmed. Two confirmed appointments can never overlap. Cancelling one frees the time. {emailing ? "Customers who left an email address hear it from us." : "Customers are not messaged: tell them yourself."}</p>
            {coming.length === 0 ? <div className="empty-state">{canFollowUp ? "Nothing coming up." : "Nothing confirmed yet."} Use "Confirm this time" on a request below.</div> : groupAppointmentsByDay(coming, setup.timezone).map((group) => (
              <div key={group.dateKey}><h3>{group.label}</h3><ul className="assistant-list" style={{ listStyle: "none", paddingLeft: 0 }}>{group.rows.map(appointmentItem)}</ul></div>
            ))}
            {past.length > 0 ? <details data-testid="booking-past" open={past.some((row) => !row.outcome)}>
              <summary>How did these go? ({past.length} in the past week)</summary>
              <p className="subtle">Only you see this.</p>
              {groupAppointmentsByDay(past, setup.timezone).reverse().map((group) => <div key={group.dateKey}><h3>{group.label}</h3><ul className="assistant-list" style={{ listStyle: "none", paddingLeft: 0 }}>{group.rows.map(appointmentItem)}</ul></div>)}
            </details> : null}
          </section>
        ) : null}

        <section className="panel panel-wide" data-testid="booking-requests">
          <h2>Requests {setup.newRequests > 0 ? <span className="status-summary">{setup.newRequests} new</span> : null}</h2>
          <label className="auth-label" htmlFor="req-filter"><span>Show</span></label>
          <select id="req-filter" className="auth-input" value={filter} onChange={(e) => { const next = e.target.value as BookingRequestStatus | ""; setFilter(next); void loadRequests(next); }}>
            <option value="">All requests</option><option value="requested">New</option><option value="needs_review">In progress</option><option value="declined">Declined</option><option value="cancelled">Cancelled</option>
          </select>
          {requests.length === 0 ? <div className="empty-state">No requests yet. When someone asks for a time, it shows up here.</div> : requests.map((row) => (
            <article className="owner-message-card booking-request" key={row.id} data-testid="booking-request">
              <strong>{row.contactName}</strong> <span className="status-summary">{appointmentsApi && appointmentForRequest(appointments, row.id) ? "Confirmed" : bookingStatusLabel[row.status] ?? row.status}</span>
              <div>{row.serviceName || "Service removed"} · {Number.isNaN(Date.parse(row.requestedStartAt)) ? "" : formatSlot(Date.parse(row.requestedStartAt), row.timezone || setup.timezone, true)}{row.staffName ? <> · asked for <strong data-testid="booking-request-person">{row.staffName}</strong></> : null}</div>
              <div className="subtle">{row.contactEmail ? <a href={`mailto:${row.contactEmail}`}>{row.contactEmail}</a> : null}{row.contactEmail && row.contactPhone ? " · " : ""}{row.contactPhone ? <a href={`tel:${row.contactPhone.replace(/[^0-9+]/g, "")}`}>{row.contactPhone}</a> : null}</div>
              <PlacePick about={`the appointment of ${row.contactName}`} id={row.id} place={row.placeId} what="booking" />
              {row.notes ? <p className="subtle">“{row.notes}”</p> : null}
              <label className="auth-label" htmlFor={`note-${row.id}`}><span>{main ? "Your note (only you see this)" : "Note (only the team sees this)"}</span></label>
              <input id={`note-${row.id}`} className="auth-input" disabled={!may} maxLength={500} value={notes[row.id] ?? row.ownerNote} onChange={(e) => setNotes((c) => ({ ...c, [row.id]: e.target.value }))} />
              {appointmentsApi && appointmentForRequest(appointments, row.id) ? <p className="auth-success" data-testid="booking-request-confirmed"><strong>Confirmed.</strong> Declining or cancelling this request also cancels the appointment and frees the time.</p> : null}
              {may ? <div className="review-actions">
                {appointmentsApi && !appointmentForRequest(appointments, row.id) && (row.status === "requested" || row.status === "needs_review") ? <button className="wide-btn" type="button" disabled={Boolean(busy)} onClick={() => confirmRequest(row)}>Confirm this time</button> : null}
                <button className="icon-btn" type="button" disabled={Boolean(busy)} onClick={() => updateRequest(row, "needs_review")}>I'm on it</button>
                <button className="icon-btn" type="button" disabled={Boolean(busy)} onClick={() => updateRequest(row, "declined")}>Decline</button>
                <button className="icon-btn" type="button" disabled={Boolean(busy)} onClick={() => updateRequest(row, "cancelled")}>Mark cancelled</button>
                <button className="icon-btn" type="button" disabled={Boolean(busy)} onClick={() => updateRequest(row, "requested")}>Mark new</button>
                {main ? <button className="icon-btn" type="button" disabled={Boolean(busy)} onClick={() => removeRequest(row)}><Trash2 size={16} /> Delete</button> : null}
              </div> : null}
            </article>
          ))}
          {requests.length >= 200 ? <p className="subtle" data-testid="booking-requests-capped">Showing the newest 200 requests. Delete old ones to see earlier ones.</p> : null}
          <p className="subtle">{emailing ? "Customers who left an email address get a short email when you confirm, decline or cancel. Call the others yourself. Terium Web does not send reminders or take payments." : appointmentsApi ? "Reply to each person yourself by email or phone. Confirming a time only blocks it on your calendar. Terium Web does not message customers, send reminders or take payments." : "Reply to each person yourself by email or phone. Terium Web does not confirm appointments, send reminders or take payments."}</p>
        </section>

        {main ? <>
        <section className="panel panel-wide" data-testid="booking-page-settings">
          <h2>Your page</h2>
          <label className="auth-label" htmlFor="bk-name"><span>Page name (customers see this)</span></label>
          <input id="bk-name" className="auth-input" maxLength={80} value={page.displayName} onChange={(e) => setPage((c) => ({ ...c, displayName: e.target.value }))} />
          <label className="auth-label" htmlFor="bk-intro"><span>Short intro (optional)</span></label>
          <textarea id="bk-intro" className="auth-input" rows={3} maxLength={600} value={page.intro} onChange={(e) => setPage((c) => ({ ...c, intro: e.target.value }))} />
          <label className="auth-label" htmlFor="bk-slug"><span>Page address</span></label>
          <input id="bk-slug" className="auth-input" maxLength={60} placeholder="my-salon" value={page.publicSlug} onChange={(e) => setPage((c) => ({ ...c, publicSlug: e.target.value }))} />
          <p className="subtle">Your link will be {window.location.origin}/book/{page.publicSlug.trim().toLowerCase() || "your-address"}</p>
          <label className="auth-label" htmlFor="bk-zone"><span>Time zone</span></label>
          <select id="bk-zone" className="auth-input" value={page.timezone} onChange={(e) => setPage((c) => ({ ...c, timezone: e.target.value }))}>
            {timeZoneOptions(page.timezone).map((z) => <option key={z.value} value={z.value}>{z.label}</option>)}
          </select>
          <label className="auth-label" htmlFor="bk-lead"><span>Minimum notice before an appointment</span></label>
          <div className="booking-hours-row">
            <input id="bk-lead" className="auth-input" inputMode="decimal" value={page.lead} onChange={(e) => setPage((c) => ({ ...c, lead: e.target.value }))} />
            <select aria-label="Minimum notice unit" className="auth-input" value={page.leadUnit} onChange={(e) => setPage((c) => ({ ...c, leadUnit: e.target.value as NoticeUnit }))}>{noticeUnits.map((u) => <option key={u.value} value={u.value}>{u.value}</option>)}</select>
          </div>
          <label className="auth-label" htmlFor="bk-adv"><span>How far ahead people can ask (days)</span></label>
          <input id="bk-adv" className="auth-input" inputMode="numeric" value={page.advance} onChange={(e) => setPage((c) => ({ ...c, advance: e.target.value }))} />
          <label className="auth-label" htmlFor="bk-policy"><span>Cancellation note (optional, shown to customers)</span></label>
          <textarea id="bk-policy" className="auth-input" rows={2} maxLength={600} value={page.policy} onChange={(e) => setPage((c) => ({ ...c, policy: e.target.value }))} />
          <button className="wide-btn" type="button" disabled={Boolean(busy)} onClick={saveSettings}>{busy === "settings" ? "Saving..." : "Save page settings"}</button>
        </section>

        {gateway.look ? <BookingLookCard api={gateway.look} intro={setup.intro} name={setup.displayName} services={setup.services} /> : null}

        <section className="panel panel-wide" data-testid="booking-services">
          <h2>Services</h2>
          {setup.services.length === 0 ? <div className="empty-state">No services yet. Add the first one below.</div> : setup.services.map((s) => (
            <div className="owner-message-card" key={s.serviceKey}><strong>{s.name}</strong> · {s.durationMinutes} min {s.active ? null : <span className="status-summary">hidden</span>}
              {editing?.key === s.serviceKey ? <div data-testid="booking-service-edit">
                <label className="auth-label" htmlFor={`svc-edit-name-${s.serviceKey}`}><span>Service name</span></label>
                <input id={`svc-edit-name-${s.serviceKey}`} className="auth-input" maxLength={120} value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
                <label className="auth-label" htmlFor={`svc-edit-min-${s.serviceKey}`}><span>How long it takes (minutes)</span></label>
                <input id={`svc-edit-min-${s.serviceKey}`} className="auth-input" inputMode="numeric" value={editing.minutes} onChange={(e) => setEditing({ ...editing, minutes: e.target.value })} />
                <div className="review-actions"><button className="wide-btn" type="button" disabled={Boolean(busy)} onClick={saveServiceEdit}>{busy === "service" ? "Saving..." : "Save service"}</button><button className="icon-btn" type="button" onClick={() => setEditing(null)}>Never mind</button></div>
              </div> : <div className="review-actions">
                <button aria-label={`Edit ${s.name}`} className="icon-btn" type="button" disabled={Boolean(busy)} onClick={() => setEditing({ key: s.serviceKey, name: s.name, minutes: String(s.durationMinutes) })}>Edit</button>
                <button className="icon-btn" type="button" disabled={Boolean(busy)} onClick={() => toggleService(s.serviceKey, !s.active)}>{s.active ? "Hide from page" : "Show on page"}</button>
              </div>}</div>
          ))}
          <label className="auth-label" htmlFor="svc-name"><span>New service name</span></label>
          <input id="svc-name" className="auth-input" maxLength={120} placeholder="Haircut" value={service.name} onChange={(e) => setService((c) => ({ ...c, name: e.target.value }))} />
          <label className="auth-label" htmlFor="svc-min"><span>How long it takes (minutes)</span></label>
          <input id="svc-min" className="auth-input" inputMode="numeric" value={service.minutes} onChange={(e) => setService((c) => ({ ...c, minutes: e.target.value }))} />
          <button className="wide-btn" type="button" disabled={Boolean(busy)} onClick={addService}>{busy === "service" ? "Saving..." : "Add service"}</button>
        </section>

        <section className="panel panel-wide" data-testid="booking-hours">
          <h2>Opening hours</h2>
          <p className="subtle">Customers can only ask for times inside these hours, in {timeZoneWords(setup.timezone)}.</p>
          {weekdayDisplayOrder.map((weekday) => (
            <div className="booking-hours-row" key={weekday}>
              <label className="booking-hours-day"><input type="checkbox" checked={days[weekday].open} onChange={(e) => setDays((c) => c.map((d, i) => (i === weekday ? { ...d, open: e.target.checked } : d)))} /> <span>{weekdayNames[weekday]}</span></label>
              {days[weekday].open ? <>
                <input className="auth-input" type="time" step={300} aria-label={`${weekdayNames[weekday]} opens`} value={days[weekday].start} onChange={(e) => setDays((c) => c.map((d, i) => (i === weekday ? { ...d, start: e.target.value } : d)))} />
                <span aria-hidden="true">to</span>
                <input className="auth-input" type="time" step={300} aria-label={`${weekdayNames[weekday]} closes`} value={days[weekday].end} onChange={(e) => setDays((c) => c.map((d, i) => (i === weekday ? { ...d, end: e.target.value } : d)))} />
                {extras.map((extra, index) => (extra.weekday === weekday ? <span className="booking-hours-row" data-testid="booking-break" key={`break-${index}`}>
                  <span>and</span>
                  <input className="auth-input" type="time" step={300} aria-label={`${weekdayNames[weekday]} opens again after the break`} value={extra.start} onChange={(e) => setExtras((c) => c.map((x, i) => (i === index ? { ...x, start: e.target.value } : x)))} />
                  <span aria-hidden="true">to</span>
                  <input className="auth-input" type="time" step={300} aria-label={`${weekdayNames[weekday]} closes after the break`} value={extra.end} onChange={(e) => setExtras((c) => c.map((x, i) => (i === index ? { ...x, end: e.target.value } : x)))} />
                  <button aria-label={`Take out the ${weekdayNames[weekday]} break`} className="icon-btn" type="button" onClick={() => removeBreak(weekday, index)}>No break</button>
                </span> : null))}
                {extras.some((x) => x.weekday === weekday) ? null : <button aria-label={`Add a break on ${weekdayNames[weekday]}`} className="icon-btn" type="button" onClick={() => addBreak(weekday)}>Add a break</button>}
              </> : <span className="subtle">Closed</span>}
            </div>
          ))}
          <button className="wide-btn" type="button" disabled={Boolean(busy)} onClick={saveHours}>{busy === "hours" ? "Saving..." : "Save opening hours"}</button>
        </section>
        </> : null}
      </> : null}
    </section></main>
  );
}
