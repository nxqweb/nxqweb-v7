import { ChevronRight } from "lucide-react";
import { arrivalWords, dayWords, daysWords, jobHref, jobToday, upper, type LateChain, type LinkJob, type LinkTab } from "../../lib/webLink";
import { waitingForUs } from "../../lib/webLinkAsks";
import { fixGroups } from "../../lib/webLinkFixes";
import { HoldsUp } from "./LinkLate";
import { GoLink, ToneChip } from "./linkParts";

const tabOf: Record<string, LinkTab> = { material: "materials", work: "companies", deadline: "schedule" };

/** The start of a job: what comes today, what is late, what waits. */
export function LinkToday({ chain, job, now }: { chain: LateChain; job: LinkJob; now: Date }) {
  const { today, worries, next, arriving, moving, late, people, unanswered } = jobToday(job, now, chain);
  const asks = waitingForUs(job).length;
  const { toFix, toCheck } = fixGroups(job.fixes), fixes = toFix.length + toCheck.length;
  const pushed = next ? chain.because(next.id) : null;
  const looksOnly = job.seat.side === "viewer";
  const href = (tab: LinkTab) => jobHref(job.job.id, tab);
  const tiles = looksOnly ? [] : [
    { key: "arriving", tab: "materials" as const, label: "Arriving today", value: String(arriving.length), note: moving ? `${moving} on the way right now` : "Nothing on the way", waits: false },
    { key: "late", tab: "materials" as const, label: "Late", value: String(late), note: late ? "Look at these first" : "Nothing is late", waits: late > 0 },
    { key: "people", tab: "companies" as const, label: "People on site today", value: String(people), note: unanswered ? `${unanswered} invited, not joined yet` : "From the planned days", waits: false },
    { key: "answers", tab: "questions" as const, label: "Questions for you", value: String(asks), note: asks ? "Somebody waits for you" : "Nobody waits for you", waits: asks > 0 },
    { key: "fixes", tab: "fixes" as const, label: "On the fix list", value: String(fixes), note: fixes ? [toFix.length ? `${toFix.length} to fix` : "", toCheck.length ? `${toCheck.length} to check` : ""].filter(Boolean).join(", ") : "Nothing for you", waits: fixes > 0 },
  ];
  return (
    <>
      {tiles.length ? <ul aria-label="Today in numbers" className="wl-tiles" data-testid="wl-tiles">{tiles.map((tile) => <li key={tile.key}><GoLink className={`panel wl-tile${tile.waits ? " is-waiting" : ""}`} to={href(tile.tab)}><span>{tile.label}</span><strong>{tile.value}</strong><small>{tile.note}</small></GoLink></li>)}</ul> : null}
      <section aria-labelledby="wl-next" className="panel panel-wide" data-testid="wl-next">
        <h2 id="wl-next">Next deadline</h2>
        {next ? <><p className="wl-next"><strong>{next.name}</strong><span>{upper(dayWords(next.due_on, today))}</span></p>{pushed ? <p className="wl-why is-risk"><ToneChip tone="risk" /> {pushed.days === null ? "It may move" : `It could be ${daysWords(pushed.days)} late`} because of {pushed.cause}.</p> : null}</> : <p className="subtle">No open date ahead.</p>}
      </section>
      <section aria-labelledby="wl-first" className="panel panel-wide" data-testid="wl-worries">
        <h2 id="wl-first">Look at this first</h2>
        {worries.length ? <ul className="wl-list">{worries.slice(0, 8).map((w) => <li key={w.key}><GoLink className="wl-line-link" to={`${href(tabOf[w.kind])}#${w.id}`}><span><strong>{w.title}</strong><small>{w.why}</small></span><ToneChip tone={w.tone} /><ChevronRight aria-hidden="true" size={18} /></GoLink><HoldsUp held={w.holds} most={3} /></li>)}</ul> : <p className="subtle">Nothing is late and nothing looks like it will be.</p>}
        {worries.length > 8 ? <p className="subtle">And {worries.length - 8} more in the lists.</p> : null}
      </section>
      {!looksOnly ? (
        <section aria-labelledby="wl-arriving" className="panel panel-wide" data-testid="wl-arriving">
          <h2 id="wl-arriving">Arriving today</h2>
          {arriving.length ? <ul className="wl-list">{arriving.map((m) => <li key={m.id}><GoLink className="wl-line-link wl-line-tall" to={`${href("materials")}#${m.id}`}><span><strong>{m.name}</strong><small>{[m.amount, m.company, m.spot].filter(Boolean).join(" · ")}</small></span><b>{m.status === "on_the_way" && m.arrives_at ? arrivalWords(m, today) : "Time not known yet"}</b></GoLink></li>)}</ul> : <p className="subtle">Nothing is planned to arrive today.</p>}
        </section>
      ) : null}
    </>
  );
}
