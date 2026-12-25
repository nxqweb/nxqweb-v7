import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, ClipboardList } from "lucide-react";
import { localDateKey } from "../lib/bookingTime";
import { rangeFor, rangeLabel, stepRange, summaryBlocks, summaryToCsv, type ClientSummary, type SummaryGateway, type SummaryRange } from "../lib/clientSummary";
import { downloadFile } from "../lib/csv";

const TOP_ITEMS = 10;
// The daily and weekly summary, with two ways to keep it: a file for a spreadsheet, and the print window (which can save a PDF). Emailing it stays off until email is set up.
export function ClientSummaryPage({ gateway }: { gateway: SummaryGateway | null }) {
  const [zone, setZone] = useState<{ timeZone: string; today: string } | null>(null);
  const [kind, setKind] = useState<SummaryRange>("day");
  const [end, setEnd] = useState("");
  const [answer, setAnswer] = useState<{ key: string; summary: ClientSummary | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [allItems, setAllItems] = useState(false);

  useEffect(() => {
    if (!gateway || zone) return;
    let alive = true;
    const start = (timeZone: string) => { if (!alive) return; const today = localDateKey(Date.now(), timeZone); setZone({ timeZone, today }); setEnd(today); };
    gateway.timeZone().then(start, () => start(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"));
    return () => { alive = false; };
  }, [gateway, zone]);
  const { from, to } = useMemo(() => (end ? rangeFor(kind, end) : { from: "", to: "" }), [kind, end]);
  const key = `${from}|${to}|${attempt}`;
  useEffect(() => {
    if (!gateway || !zone || !from) return;
    let alive = true;
    gateway.load(from, to, zone.timeZone).then((summary) => { if (alive) setAnswer({ key, summary }); }, () => { if (alive) setAnswer({ key, summary: null }); });
    return () => { alive = false; };
  }, [gateway, zone, from, to, key]);

  const header = (
    <div className="panel-title panel-title-row">
      <div className="panel-title"><ClipboardList size={22} /><div><h1>Summary</h1><p className="subtle">What came in, by day or by week.</p></div></div>
      <a className="icon-btn no-print" href="/client"><ArrowLeft size={16} /> Client portal</a>
    </div>
  );
  if (!gateway) return <main className="nxq-page"><section className="portal-shell">{header}<div className="empty-state" role="status">The summary is not ready for your account yet.</div></section></main>;
  const current = answer?.key === key ? answer : null; // an answer for other days is never shown under these days
  const summary = current?.summary ?? null;
  const items = summary?.store?.items ?? [];
  return (
    <main className="nxq-page">
      <section className="portal-shell receptionist-page summary-page">
        {header}
        <section className="panel panel-wide no-print" aria-label="Which days">
          <div aria-label="Day or week" className="receptionist-choices" role="group">
            <button aria-pressed={kind === "day"} className="icon-btn" onClick={() => setKind("day")} type="button">One day</button>
            <button aria-pressed={kind === "week"} className="icon-btn" onClick={() => setKind("week")} type="button">Seven days</button>
          </div>
          <div className="receptionist-call-actions">
            <button aria-label="Earlier" className="icon-btn" disabled={!end} onClick={() => setEnd(stepRange(kind, end, -1, zone!.today))} type="button"><ChevronLeft aria-hidden="true" size={18} /></button>
            <label className="sr-only" htmlFor="summary-day">{kind === "day" ? "Day" : "Last day of the week"}</label>
            <input className="auth-input" id="summary-day" max={zone?.today} onChange={(event) => { if (/^\d{4}-\d{2}-\d{2}$/.test(event.target.value) && event.target.value <= zone!.today) setEnd(event.target.value); }} type="date" value={end} />
            <button aria-label="Later" className="icon-btn" disabled={!end || end === zone?.today} onClick={() => setEnd(stepRange(kind, end, 1, zone!.today))} type="button"><ChevronRight aria-hidden="true" size={18} /></button>
          </div>
        </section>
        {!current ? <div className="empty-state" role="status">Loading...</div> : null}
        {current && !summary ? <div className="auth-error" role="alert">Your summary could not be loaded right now. <button className="icon-btn" onClick={() => setAttempt(attempt + 1)} type="button">Try again</button></div> : null}
        {summary ? (
          <article className="panel panel-wide summary-sheet" data-testid="summary-sheet">
            <h2>{rangeLabel(from, to)}</h2>
            {to === zone?.today ? <p className="subtle">Today is still going, so these numbers can grow.</p> : null}
            <div className="summary-blocks">
              {summaryBlocks(summary).map((block) => (
                <section key={block.key}><h3>{block.title}</h3><dl>{block.rows.map((row) => <div key={row.label}><dt>{row.label}</dt><dd>{row.value}</dd></div>)}</dl></section>
              ))}
            </div>
            {items.length ? (
              <section>
                <h3>What was bought</h3>
                <dl>{(allItems ? items : items.slice(0, TOP_ITEMS)).map((item) => <div key={item.name}><dt>{item.name}</dt><dd>{item.quantity.toLocaleString("en-US")}</dd></div>)}</dl>
                {items.length > TOP_ITEMS ? <button className="icon-btn no-print" onClick={() => setAllItems(!allItems)} type="button">{allItems ? "Show the top 10" : `Show all ${items.length}`}</button> : null}
              </section>
            ) : null}
            <p className="subtle">{summary.store ? "Sales are paid orders without test orders. A refund counts when its amount is known. " : ""}Times are in {summary.timeZone.replace(/_/g, " ")}.</p>
            <div className="receptionist-call-actions no-print">
              <button className="wide-btn" onClick={() => downloadFile(`summary-${from === to ? from : `${from}-to-${to}`}.csv`, summaryToCsv(summary))} type="button">Download for a spreadsheet</button>
              <button className="icon-btn" onClick={() => window.print()} type="button">Print or save as PDF</button>
            </div>
          </article>
        ) : null}
      </section>
    </main>
  );
}
