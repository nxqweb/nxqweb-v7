import { CalendarClock, X } from "lucide-react";
import { siteBookingPage } from "../../lib/sitePlace";
import { dateStub, type TicketTime } from "../../lib/siteTicket";

// The times on a ticket, soonest first, each with its date torn off like a real ticket. waiting: the words under the time the order waits at.
export function TicketTimes({ times, waitAt = "", waiting = "", onRemove }: { times: TicketTime[]; waitAt?: string; waiting?: string; onRemove?: (id: string) => void }) {
  if (times.length === 0) return null;
  return <ol className="ticket-times" aria-label="Times on your ticket" data-testid="ticket-times">{times.map((time) => {
    const stub = dateStub(time);
    return <li key={time.id}>
      <span className="ticket-stub" aria-hidden="true"><small>{stub.month}</small><strong>{stub.day}</strong></span>
      <div>
        <strong>{time.serviceName}</strong>
        <p className="subtle"><span className="sr-only">{stub.month} {stub.day}, </span>{stub.hour}{time.personName ? ` with ${time.personName}` : ""}</p>
        {time.code ? <p className="subtle">Asked for{time.code === "sent" ? "" : <>, code <b>{time.code}</b></>}. The business still has to confirm.</p> : null}
        {waitAt === time.id && waiting ? <p className="ticket-waiting"><CalendarClock size={15} aria-hidden="true" /> {waiting}</p> : null}
      </div>
      {onRemove ? <button className="icon-btn store-round-btn" type="button" onClick={() => onRemove(time.id)} aria-label={`Take ${time.serviceName} off the ticket`}><X size={15} /></button> : null}
    </li>;
  })}</ol>;
}

// After a ticket with only times on it was sent: nothing was paid and nothing is confirmed yet.
export function TicketAsked({ times, businessName, onKeepShopping }: { times: TicketTime[]; businessName: string; onKeepShopping: () => void }) {
  return <section className="store-thanks" role="status" data-testid="ticket-asked">
    <CalendarClock className="store-thanks-mark" size={64} strokeWidth={1.5} aria-hidden="true" />
    <h2>Request sent</h2>
    <p>{businessName} has your request and still has to confirm it. Nothing was charged.</p>
    <TicketTimes times={times} />
    <p className="subtle">No confirmation email is sent yet, so keep your code. <a href={siteBookingPage}>Check or cancel it on the booking page.</a></p>
    <button className="wide-btn" type="button" onClick={onKeepShopping}>Back to the shop</button>
  </section>;
}
