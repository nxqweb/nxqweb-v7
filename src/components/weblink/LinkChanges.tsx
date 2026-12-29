import { useCallback, useEffect, useState } from "react";
import { formatDateTimeShort } from "../../lib/format";
import { dayOf, eventWords, type LinkEvent, type LinkJob } from "../../lib/webLink";
import type { LinkApi } from "../../lib/webLinkApi";

/** Who changed what on this job, newest first. */
export function LinkChanges({ api, job, now }: { api: LinkApi; job: LinkJob; now: Date }) {
  const [events, setEvents] = useState<LinkEvent[] | null>(null);
  const [more, setMore] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async (before: number | null) => {
    const page = await api.history(job.job.id, before);
    if (!page.ok) { setError(page.message); return; }
    setError(""); setMore(page.value.length === 50);
    setEvents((old) => (before === null ? page.value : [...(old ?? []), ...page.value]));
  }, [api, job.job.id]);
  useEffect(() => { void load(null); }, [load]);
  const today = dayOf(now);
  return (
    <section aria-labelledby="wl-changes" className="panel panel-wide" data-testid="wl-changes">
      <h2 id="wl-changes">What changed</h2>
      <p className="subtle">Everything on this job that you may see. Private notes and costs are never in here.</p>
      {error ? <div className="auth-error" role="alert">{error} <button className="icon-btn" onClick={() => void load(null)} type="button">Try again</button></div> : null}
      {!events && !error ? <div className="empty-state" role="status">Loading…</div> : null}
      {events && !events.length ? <div className="empty-state">Nothing has changed yet.</div> : null}
      {events?.length ? <ol className="wl-changes">{events.map((event) => { const { title, lines } = eventWords(event, today); return <li key={event.id}><p><strong>{title}</strong><small>{[event.person, formatDateTimeShort(event.at)].filter(Boolean).join(" · ")}</small></p>{lines.length ? <ul>{lines.map((line) => <li key={line}>{line}</li>)}</ul> : null}</li>; })}</ol> : null}
      {more && events?.length ? <button className="icon-btn" onClick={() => void load(events[events.length - 1].id)} type="button">Show older ones</button> : null}
    </section>
  );
}
