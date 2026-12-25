import { useCallback, useEffect, useRef, useState } from "react";
import { friendlyBookingError } from "./bookingForm";
import { addTime, emptyTicket, keepAt, markSent, removeTime, requestNote, restoreTicket, serializeTicket, ticketKey, ticketSignature, timeLabel, type SiteTicket, type TicketTime } from "./siteTicket";
import { sitePlace } from "./sitePlace";

export type TicketContact = { name: string; email: string; phone: string; note: string };

// The ticket of this website, remembered in the browser. Only a client's website with both a shop and a booking page has one; everywhere else it stays empty and nothing changes.
export function useSiteTicket() {
  const site = sitePlace();
  const shop = site?.shop && site.book ? site.shop : "";
  const book = site?.book ?? "";
  const [ticket, setTicket] = useState<SiteTicket>(() => {
    if (!shop) return emptyTicket;
    try { return restoreTicket(window.localStorage.getItem(ticketKey(shop)), Date.now()); } catch { return emptyTicket; }
  });
  const now = useRef(ticket); // read by send() while it is still running
  const save = useCallback((next: SiteTicket) => {
    now.current = next;
    setTicket(next);
    if (!shop) return;
    try { if (next.times.length) window.localStorage.setItem(ticketKey(shop), serializeTicket(next)); else window.localStorage.removeItem(ticketKey(shop)); } catch { /* private browsing: it lasts as long as the page */ }
  }, [shop]);
  // The browser's back button can bring back a page from before something was added on the other page.
  useEffect(() => {
    if (!shop) return;
    const onShow = (event: PageTransitionEvent) => { if (event.persisted) try { save(restoreTicket(window.localStorage.getItem(ticketKey(shop)), Date.now())); } catch { /* keep what is here */ } };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, [shop, save]);

  const add = useCallback((time: Omit<TicketTime, "code">) => { const result = addTime(now.current, time); save(result.ticket); return result.problem; }, [save]);
  const remove = useCallback((id: string) => save(removeTime(now.current, id)), [save]);
  const keep = useCallback((id: string) => save(keepAt(now.current, id)), [save]);
  const clear = useCallback(() => save(emptyTicket), [save]);
  // Asks the business for every time that has not been asked for yet. Stops at the first refusal and says which time it was; what was already sent stays sent.
  const send = useCallback(async (contact: TicketContact, lines: { name: string; quantity: number }[], waiting: boolean): Promise<{ ticket: SiteTicket; problem: string }> => {
    const { publicBookingGateway } = await import("./bookingConfig");
    for (const time of now.current.times.filter((item) => !item.code)) {
      try {
        if (!publicBookingGateway) throw new Error("");
        const result = await publicBookingGateway.submit({
          slug: book, serviceKey: time.serviceKey, startIso: time.startIso, name: contact.name.trim(), email: contact.email.trim(), phone: contact.phone.trim(),
          notes: requestNote(now.current, time, waiting, lines, contact.note), idempotencyKey: time.id, website: "", ...(time.staffKey ? { staffKey: time.staffKey } : {}),
        });
        save(markSent(now.current, time.id, result.requestCode || "sent"));
      } catch (failure) {
        return { ticket: now.current, problem: `${timeLabel(time)}: ${friendlyBookingError(failure instanceof Error ? failure.message : "")}` };
      }
    }
    return { ticket: now.current, problem: "" };
  }, [book, save]);

  return { on: Boolean(shop), ticket, signature: ticketSignature(ticket), add, remove, keep, clear, send };
}
