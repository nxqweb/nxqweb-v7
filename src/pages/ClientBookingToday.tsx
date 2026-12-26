import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, CalendarCheck, Phone, RefreshCw } from "lucide-react";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";
import { ownerBookingGateway } from "../lib/bookingConfig";
import { buildTodayView, type TodayView } from "../lib/bookingToday";
import { emptyBookingSetup, friendlyOwnerBookingError, type OwnerBookingGateway } from "../lib/bookingGateway";
import { formatSlot } from "../lib/bookingTime";

const timeOnly = (ms: number, timeZone: string) => { try { return new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(new Date(ms)); } catch { return ""; } };

// A phone-friendly "Today" page: today's confirmed appointments and the requests still waiting. Read-only; answering happens on /client/booking.
export function ClientBookingToday({ gateway }: { gateway: OwnerBookingGateway | null }) {
  const [view, setView] = useState<TodayView | null>(null);
  const [zone, setZone] = useState("America/Los_Angeles");
  const [state, setState] = useState<"loading" | "ready" | "no-plan" | "no-business" | "closed" | "error">(gateway ? "loading" : "closed");
  const [message, setMessage] = useState("");
  const [updated, setUpdated] = useState("");

  const refresh = useCallback(async () => {
    if (!gateway) return;
    try {
      const setup = await gateway.load();
      if (!setup.available) { setState("no-plan"); return; }
      if (!setup.hasWorkspace) { setState("ready"); setView(buildTodayView([], [], setup.timezone || emptyBookingSetup.timezone, Date.now())); setZone(setup.timezone || emptyBookingSetup.timezone); return; }
      const tz = setup.timezone || emptyBookingSetup.timezone;
      const requests = await gateway.listRequests("");
      const from = new Date(Date.now() - 86400000).toISOString(); const to = new Date(Date.now() + 91 * 86400000).toISOString();
      const appointments = gateway.appointments ? await gateway.appointments.listAppointments(from, to) : [];
      setZone(tz); setView(buildTodayView(appointments, requests, tz, Date.now())); setState("ready"); setMessage("");
      setUpdated(timeOnly(Date.now(), tz));
    } catch (e) {
      if (/Client workspace not found/i.test(String((e as Error)?.message ?? e))) { setState("no-business"); return; }
      setMessage(friendlyOwnerBookingError((e as Error)?.message) || "Today could not be loaded right now. Please try again shortly."); setState("error");
    }
  }, [gateway]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => { if (!gateway) return; const id = window.setInterval(() => { void refresh(); }, 60000); return () => window.clearInterval(id); }, [gateway, refresh]);

  return (
    <main className="nxq-page">
      <section className="portal-shell" data-testid="booking-today">
        <div className="portal-head">
          <div>
            <span className="eyebrow"><CalendarCheck size={16} /> Today</span>
            <h1>{view ? view.dayLabel : "Today"}</h1>
            {updated ? <p className="subtle">Updated {updated}. It refreshes by itself every minute.</p> : null}
          </div>
          <div className="review-actions">
            <a className="icon-btn" href="/client/booking"><ArrowLeft size={16} /> Booking</a>
            <button className="icon-btn" type="button" onClick={() => void refresh()}><RefreshCw size={16} /> Refresh</button>
          </div>
        </div>

        {state === "closed" ? <div className="empty-state" role="status">Booking is not open yet.</div> : null}
        {state === "loading" ? <div className="empty-state" role="status">Loading...</div> : null}
        {state === "no-plan" ? <div className="empty-state" role="status">Booking is not part of your plan yet. Contact us and we will add it.</div> : null}
        {state === "no-business" ? <div className="empty-state" role="status">This login has no business behind it, so there is no booking calendar to show.</div> : null}
        {state === "error" ? <p className="auth-error" role="alert">{message}</p> : null}

        {state === "ready" && view ? <>
          <section className="panel panel-wide" data-testid="today-appointments" aria-labelledby="today-appts">
            <h2 id="today-appts">Appointments today ({view.appointments.length})</h2>
            {view.appointments.length === 0 ? <div className="empty-state">Nothing is booked for today.</div> : (
              <ul className="assistant-list">
                {view.appointments.map((a) => (
                  <li className="settings-card" key={a.id} data-testid="today-appointment">
                    <strong>{timeOnly(a.startsAtMs, zone)} to {timeOnly(a.endsAtMs, zone)}</strong>{view.nextUpId === a.id ? " (next)" : ""}
                    <div>{a.name}{a.serviceName ? ` - ${a.serviceName}` : ""}</div>
                    {a.contact ? <div className="subtle">{a.contact}</div> : null}
                    {a.phoneHref ? <a className="icon-btn" href={a.phoneHref}><Phone size={16} /> Call</a> : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="panel panel-wide" data-testid="today-waiting" aria-labelledby="today-wait">
            <h2 id="today-wait">Requests waiting for an answer ({view.waiting.length})</h2>
            {view.waiting.length === 0 ? <div className="empty-state">No requests are waiting.</div> : (
              <ul className="assistant-list">
                {view.waiting.map((r) => (
                  <li className="settings-card" key={r.id} data-testid="today-request">
                    <strong>{formatSlot(r.startMs, zone)}</strong>
                    <div>{r.name}{r.serviceName ? ` - ${r.serviceName}` : ""}</div>
                    {r.contact ? <div className="subtle">{r.contact}</div> : null}
                    {r.phoneHref ? <a className="icon-btn" href={r.phoneHref}><Phone size={16} /> Call</a> : null}
                  </li>
                ))}
              </ul>
            )}
            <p className="subtle">Answer a request on the booking screen. Confirming blocks the time on your calendar. Unless emails to customers are on there, customers are not messaged.</p>
            <a className="wide-btn" href="/client/booking">Open the booking screen</a>
          </section>
        </> : null}
      </section>
    </main>
  );
}

// Connects /client/today to the database; a visitor who is not signed in goes to the login page, like the other client pages.
export function ClientBookingTodayRoute() {
  const gateway = ownerBookingGateway;
  const [ready, setReady] = useState(!gateway);
  useEffect(() => {
    if (!gateway) return;
    if (!isSupabaseConfigured || !supabase) { window.location.replace("/portal/login"); return; }
    let alive = true;
    void supabase.auth.getSession().then((result) => {
      if (!alive) return;
      if (!result.data.session) { window.location.replace("/portal/login"); return; }
      setReady(true);
    }).catch(() => { if (alive) window.location.replace("/portal/login"); });
    return () => { alive = false; };
  }, [gateway]);
  if (!ready) return <main className="nxq-page"><section className="portal-shell"><div className="empty-state" role="status">Loading...</div></section></main>;
  return <ClientBookingToday gateway={gateway} />;
}
