import { useCallback, useEffect, useState } from "react";
import type { ReceptionistGateway } from "../../lib/receptionist";
import { SavingWords } from "./SavingWords";
import { useSaving } from "./useSaving";

// The private link that shows the calendar in Apple Calendar, Google Calendar or Outlook. Shown once, replaceable, and it never holds a customer's name or number.
export function CalendarLink({ gateway }: { gateway: ReceptionistGateway }) {
  const link = gateway.calendarLink;
  const [since, setSince] = useState<string | null | undefined>(undefined);
  const [address, setAddress] = useState("");
  const [copied, setCopied] = useState(false);
  const { busy, notice, error, run } = useSaving();
  const read = useCallback(async () => { if (link) try { setSince(await link.since()); } catch { setSince(undefined); } }, [link]);
  useEffect(() => { void read(); }, [read]);
  if (!link) return null;
  const make = async () => { let made = ""; if (await run(async () => { made = await link.create(); }, since ? "Here is your new link. The old one stopped working." : "Here is your link.")) { setAddress(made); setCopied(false); await read(); } };
  const end = async () => { if (await run(() => link.end(), "The link stopped working.")) { setAddress(""); await read(); } };
  return (
    <section className="panel panel-wide" aria-labelledby="receptionist-link-title">
      <h2 id="receptionist-link-title">See it in your own calendar app</h2>
      <p>Make a private link and add it in Apple Calendar, Google Calendar or Outlook as a calendar you subscribe to. Your appointments show up there. Changes you make in that app do not come back here.</p>
      <p className="subtle">It shows times and services, never a customer's name or number. Calendar apps look for changes on their own schedule, from every hour to once a day. Treat the link like a password.</p>
      <SavingWords error={error} notice={notice} />
      {address ? (
        <>
          <label className="auth-label" htmlFor="calendar-link">Your private link <small>(shown only now)</small></label>
          <input className="auth-input" id="calendar-link" onFocus={(event) => event.target.select()} readOnly value={address} />
          <button className="icon-btn" onClick={() => void navigator.clipboard?.writeText(address).then(() => setCopied(true), () => setCopied(false))} type="button">{copied ? "Copied" : "Copy the link"}</button>
        </>
      ) : null}
      <div className="receptionist-call-actions">
        <button className="icon-btn" disabled={busy} onClick={() => void make()} type="button">{since ? "Make a new link" : "Make my private link"}</button>
        {since ? <button className="icon-btn" disabled={busy} onClick={() => void end()} type="button">Stop the link</button> : null}
      </div>
    </section>
  );
}
