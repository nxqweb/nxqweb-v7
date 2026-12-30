import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BriefcaseBusiness, Building2, CalendarDays, ChartNoAxesColumn, CreditCard, Ellipsis, HardHat, House, ListChecks, MessageCircleQuestion, NotebookPen, Package, type LucideIcon } from "lucide-react";
import { appConfig } from "../lib/appConfig";
import { jobHref, linkPlace, tabsFor, type LinkJob, type LinkMe, type LinkSide, type LinkTab } from "../lib/webLink";
import { createLinkApi, takeLinkInvite } from "../lib/webLinkApi";
import { waitingForUs } from "../lib/webLinkAsks";
import { fixesForUs } from "../lib/webLinkFixes";
import { supabase } from "../lib/supabaseClient";
import { signOutToLogin } from "../lib/signOut";
import { LinkCompanyPage } from "../components/weblink/LinkCompanyPage";
import { LinkDoor } from "../components/weblink/LinkDoor";
import { LinkJobPage } from "../components/weblink/LinkJobPage";
import { LinkJobs } from "../components/weblink/LinkJobs";
import { LinkPlanPage } from "../components/weblink/LinkPlanPage";
import { LinkStart } from "../components/weblink/LinkStart";
import { LinkGoProvider } from "../components/weblink/linkGo";
import { GoLink } from "../components/weblink/linkParts";
import "../styles/web-link.css";

type State = "loading" | "out" | "closed" | { failed: string } | LinkMe;

// Terium Web Link (docs/WEB_LINK.md): one shared page for every company on the same job. Its own small product with its own bar; it shows nothing of a client's website, and a client's portal shows nothing of it.
export function WebLink() {
  const [state, setState] = useState<State>("loading");
  const [path, setPath] = useState(window.location.pathname);
  const [code, setCode] = useState(() => takeLinkInvite(window.location.hash));
  const [seen, setSeen] = useState<LinkJob | null>(null);
  const api = useMemo(() => (supabase ? createLinkApi(supabase) : null), []);
  const place = linkPlace(path);

  const load = useCallback(async () => {
    const session = supabase ? (await supabase.auth.getSession()).data.session : null;
    if (!api || !session) { setState("out"); return; }
    const found = await api.me();
    setState(found.ok ? (found.value.on ? found.value : "closed") : { failed: found.message });
  }, [api]);
  useEffect(() => {
    if (window.location.hash.includes("invite=")) window.history.replaceState(null, "", window.location.pathname); // the code is kept, the address can be shown to anybody
    void load();
    const back = () => setPath(window.location.pathname);
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, [load]);
  const go = useCallback((href: string) => {
    window.history.pushState(null, "", href);
    setPath(window.location.pathname);
    if (!href.includes("#")) window.scrollTo(0, 0);
    document.getElementById("main-content")?.focus({ preventScroll: true });
  }, []);
  const job = place.page === "job" && seen?.job.id === place.id ? seen : null;
  useEffect(() => { document.title = `${job ? job.job.name : place.page === "company" ? "Your company" : place.page === "plan" ? "Your plan" : "Your jobs"} | ${appConfig.companyName} Web Link`; }, [job, place.page]);

  if (state === "loading") return <Plain><div className="empty-state" role="status">Loading…</div></Plain>;
  if (state === "out" || !api) return <LinkDoor invited={Boolean(code)} onIn={() => { setState("loading"); window.location.reload(); }} />; // a fresh start also asks for the second step of a two-step login
  if (state === "closed") return <Plain><section className="panel panel-wide" data-testid="wl-closed"><h1>Web Link is not open yet</h1><p className="subtle">We are still getting it ready. Check back soon.</p><div className="client-control-row"><button className="icon-btn" onClick={() => void signOutToLogin("/link")} type="button">Log out</button></div></section></Plain>;
  if ("failed" in state) return <Plain><div className="auth-error" role="alert">{state.failed} <button className="icon-btn" onClick={() => { setState("loading"); void load(); }} type="button">Try again</button></div></Plain>;

  const starting = Boolean(code) || !state.company;
  return (
    <LinkGoProvider value={go}>
      <LinkBar company={state.company?.name ?? ""} lead={state.me?.role === "lead"} news={state.plan_news === true} job={place.page === "job" && !starting ? { id: place.id, side: job?.seat.side ?? null, tab: place.tab, waits: { questions: job ? waitingForUs(job).length : 0, fixes: job ? fixesForUs(job).length : 0 } } : null} page={starting ? "" : place.page} />
      <main className="nxq-page">
        {starting ? <LinkStart api={api} code={code} key={code} me={state} onDone={async (to) => { setCode(""); await load(); go(to); }} onNoCode={() => { setCode(""); go("/link"); }} />
          : place.page === "job" ? <LinkJobPage api={api} id={place.id} key={place.id} onSeen={setSeen} tab={place.tab} />
          : place.page === "company" ? <LinkCompanyPage api={api} me={state} onMe={load} />
          : place.page === "plan" ? <LinkPlanPage api={api} me={state} onMe={load} />
          : <LinkJobs api={api} me={state} onMe={load} />}
      </main>
    </LinkGoProvider>
  );
}

function Plain({ children }: { children: React.ReactNode }) { return <main className="nxq-page"><section className="portal-shell">{children}</section></main>; }

// On a phone a row of five fits. With more pages than that these stay in it, and the rest is behind More.
const onPhone: LinkTab[] = ["today", "materials", "fixes", "log"];
type BarTab = Exclude<LinkTab, "week" | "changes" | "more">;
const tabs: Record<BarTab, { label: string; icon: LucideIcon }> = { today: { label: "Today", icon: House }, materials: { label: "Materials", icon: Package }, companies: { label: "Companies", icon: HardHat }, schedule: { label: "Schedule", icon: CalendarDays }, questions: { label: "Questions", icon: MessageCircleQuestion }, fixes: { label: "Fix list", icon: ListChecks }, log: { label: "Daily log", icon: NotebookPen }, numbers: { label: "Numbers", icon: ChartNoAxesColumn } };

function LinkBar({ company, lead, news, job, page }: { company: string; lead: boolean; news: boolean; job: { id: string; side: LinkSide | null; tab: LinkTab; waits: Partial<Record<LinkTab, number>> } | null; page: string }) {
  const shown = job?.side ? tabsFor(job.side).filter((tab): tab is BarTab => tab !== "week" && tab !== "changes" && tab !== "more") : [], long = shown.length > 4;
  const behind = (tab: LinkTab) => long && !onPhone.includes(tab), waitsBehind = shown.reduce((sum, tab) => sum + (behind(tab) ? job?.waits[tab] ?? 0 : 0), 0);
  const here = job && job.side ? (tabsFor(job.side).includes(job.tab) ? job.tab : tabsFor(job.side)[0]) : null;
  // On a small tablet the row slides sideways: the open page is always in it.
  const row = useRef<HTMLElement>(null);
  useEffect(() => { const open = row.current?.querySelector<HTMLElement>("[aria-current]"); if (row.current && open) row.current.scrollLeft += open.getBoundingClientRect().right - row.current.getBoundingClientRect().right; }, [here]);
  return (
    <header className="portal-bar portal-bar-client wl-bar">
      <div className="portal-bar-inner">
        <GoLink className="portal-bar-brand" to="/link"><span aria-hidden="true" className="wl-initial">{(company || appConfig.companyName).trim().charAt(0).toUpperCase()}</span><span className="wl-bar-name">{company || appConfig.companyName}</span><span className="wl-mark">Web Link</span></GoLink>
        {company ? <nav aria-label="Your tabs" className="portal-tabs" ref={row}>
          <GoLink className={`portal-tab${long ? " portal-tab-rest" : ""}`} current={page === "jobs"} to="/link"><BriefcaseBusiness aria-hidden="true" />Jobs</GoLink>
          {job ? <>{shown.map((tab) => { const { label, icon: Icon } = tabs[tab], waits = job.waits[tab] ?? 0; return <GoLink className={`portal-tab${behind(tab) ? " portal-tab-rest" : ""}`} current={here === tab} key={tab} label={waits ? `${label}, ${waits} waiting for you` : undefined} to={jobHref(job.id, tab)}><Icon aria-hidden="true" />{label}{waits ? <span aria-hidden="true" className="wl-dot" /> : null}</GoLink>; })}
            {long ? <GoLink className="portal-tab wl-tab-more" current={here !== null && behind(here)} label={waitsBehind ? `More, ${waitsBehind} waiting for you` : undefined} to={jobHref(job.id, "more")}><Ellipsis aria-hidden="true" />More{waitsBehind ? <span aria-hidden="true" className="wl-dot" /> : null}</GoLink> : null}</>
            : <><GoLink className="portal-tab" current={page === "company"} to="/link/company"><Building2 aria-hidden="true" />Your company</GoLink>
              {lead ? <GoLink className="portal-tab" current={page === "plan"} label={news ? "Your plan, there is an offer" : undefined} to="/link/plan"><CreditCard aria-hidden="true" />Your plan{news ? <span aria-hidden="true" className="wl-dot" /> : null}</GoLink> : null}</>}
        </nav> : null}
      </div>
    </header>
  );
}
