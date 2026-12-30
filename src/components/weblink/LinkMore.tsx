import { ChevronRight } from "lucide-react";
import { jobHref, type LinkJob, type LinkTab } from "../../lib/webLink";
import { waitingForUs } from "../../lib/webLinkAsks";
import { GoLink } from "./linkParts";

/** Where the row at the bottom of a phone ends: everything that has no place in it. */
export function LinkMore({ job }: { job: LinkJob }) {
  const asks = waitingForUs(job).length;
  const rows: { tab: LinkTab; name: string; note: string; waits?: boolean }[] = [
    { tab: "companies", name: "Companies", note: "Who is on the job, their crews and whom to call" }, { tab: "schedule", name: "Schedule", note: "Three weeks ahead and the dates that count" },
    { tab: "questions", name: "Questions", note: asks ? `${asks} waiting for you` : "Questions, and changes to what was agreed", waits: asks > 0 }, { tab: "numbers", name: "Numbers", note: "Who delivers as promised, what moved, how long answers take" }, { tab: "week", name: "One week on one page", note: "To read, to print or to hand out" },
    { tab: "changes", name: "What changed", note: "Who changed what, and when" },
  ];
  return (
    <section aria-labelledby="wl-more" className="panel panel-wide" data-testid="wl-more"><h2 id="wl-more">More of this job</h2>
      <ul className="wl-list">{[...rows.map((row) => <li key={row.tab}><GoLink className="wl-line-link" to={jobHref(job.job.id, row.tab)}><span><strong>{row.name}</strong><small>{row.note}</small></span>{row.waits ? <span aria-hidden="true" className="wl-dot" /> : null}<ChevronRight aria-hidden="true" size={18} /></GoLink></li>), <li key="jobs"><GoLink className="wl-line-link" to="/link"><span><strong>Your jobs</strong><small>Every job your company is on</small></span><ChevronRight aria-hidden="true" size={18} /></GoLink></li>]}</ul></section>
  );
}
