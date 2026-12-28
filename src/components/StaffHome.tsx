import { useCallback, useEffect, useState } from "react";
import { ChevronRight, CircleUserRound, LogOut, RefreshCw } from "lucide-react";
import { appConfig } from "../lib/appConfig";
import { roleLabel, staffRoles, tabsForStaff, type StaffAccess } from "../lib/staffAccess";
import { firstTasks, greeting } from "../lib/staffHome";
import { readStaffHome, type StaffHomeAnswer } from "../lib/staffHomeRead";
import { placeWords } from "../lib/places";
import { signOutToLogin } from "../lib/signOut";
import { supabase } from "../lib/supabaseClient";
import { TwoStepCard } from "./TwoStepCard";

const clock = () => new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }).format(new Date());

// The start page of a staff member: today in a few numbers, what waits for them, and the pages of their role. Everything that decides about the business stays with the main account.
export function StaffHome({ access }: { access: StaffAccess }) {
  const [answer, setAnswer] = useState<StaffHomeAnswer | null>(null);
  const [updated, setUpdated] = useState("");
  const [busy, setBusy] = useState(true);
  const pages = tabsForStaff(access).flatMap((tab) => tab.pages);
  const changes = Object.values(access.areas).includes("change");

  const load = useCallback(async () => {
    if (!supabase) return;
    setBusy(true);
    setAnswer(await readStaffHome(supabase, access));
    setUpdated(clock()); setBusy(false);
  }, [access]);
  useEffect(() => { void load(); }, [load]);
  // Coming back to the page after a while shows the numbers of now.
  useEffect(() => {
    const back = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [load]);

  const tiles = answer?.sections.flatMap((section) => section.tiles) ?? [];
  const week = answer?.sections.find((section) => section.week)?.week;
  const { shown, more } = firstTasks(answer?.sections.map((section) => section.tasks) ?? []);
  return (
    <main className="nxq-page"><section className="portal-shell" data-testid="staff-home">
      <div className="staff-hello">
        <div><h1>{greeting(access.name, new Date().getHours())}</h1><p className="subtle">{new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric" }).format(new Date())}{updated ? `. Updated ${updated}.` : "."}</p>{access.everywhere ? null : <p className="subtle" data-testid="staff-where">You work for {placeWords(access.places, access.places.map((place) => place.id))}: you see the orders, requests, appointments and leads of {access.places.length === 1 ? "that location" : "those locations"}.</p>}</div>
        {pages.length ? <button className="icon-btn" disabled={busy} onClick={() => void load()} type="button"><RefreshCw aria-hidden="true" size={16} /> Refresh</button> : null}
      </div>
      {!pages.length ? <div className="empty-state">There is nothing for your role here yet. {access.businessName} has not switched on the parts you work with.</div> : null}
      {pages.length && !answer ? <div className="empty-state" role="status">Loading…</div> : null}
      {answer?.missing.length ? <p className="notice-card" role="status">We could not load this right now: {answer.missing.join(", ")}. The pages below still work.</p> : null}
      {tiles.length ? (
        <ul aria-label="Today in numbers" className="staff-tiles" data-testid="staff-tiles">
          {tiles.map((tile) => <li key={tile.key}><a className={`staff-tile${tile.waits ? " is-waiting" : ""}`} data-testid={`staff-tile-${tile.key}`} href={tile.href}><span>{tile.label}</span><strong>{tile.value}</strong><small>{tile.note}</small></a></li>)}
        </ul>
      ) : null}
      {answer && tiles.length && Object.keys(access.areas).some((area) => ["orders", "bookings", "leads"].includes(area)) ? (
        <section aria-labelledby="staff-next" className="panel panel-wide" data-testid="staff-next">
          <h2 id="staff-next">{changes ? "Do this next" : "Waiting right now"}</h2>
          {shown.length ? <ul className="staff-tasks">{shown.map((task) => <li key={task.key}><a href={task.href}><span><strong>{task.title}</strong><small>{task.note}</small></span><ChevronRight aria-hidden="true" size={18} /></a></li>)}</ul> : <p className="subtle">Nothing is waiting. All caught up.</p>}
          {more ? <p className="subtle">And {more} more on the pages below.</p> : null}
        </section>
      ) : null}
      {week ? (
        <section aria-labelledby="staff-week" className="panel panel-wide">
          <h2 id="staff-week">Appointments in the next 7 days</h2>
          <ol className="staff-week" data-testid="staff-week">{week.map((day) => <li className={day.today ? "is-today" : undefined} key={day.key}><span>{day.day}</span><strong>{day.count}</strong></li>)}</ol>
        </section>
      ) : null}
      {pages.length ? <><h2 className="staff-heading">Your pages</h2>
        <nav aria-label="Your pages" className="staff-cards">
          {pages.map((page) => <a className="panel staff-card" href={page.href} key={page.href}><strong>{page.label}</strong><span className="subtle">{page.hint}</span></a>)}
        </nav></> : null}
      <StaffLogin access={access} />
    </section></main>
  );
}

function StaffLogin({ access }: { access: StaffAccess }) {
  const [leaving, setLeaving] = useState<"" | "asking" | "busy" | "failed">("");
  async function leave() {
    if (!supabase) return;
    setLeaving("busy");
    const result = await supabase.rpc("staff_leave");
    if (result.error) { setLeaving("failed"); return; }
    await signOutToLogin();
  }
  return (
    <>
      <section className="panel panel-wide" data-testid="staff-login">
        <div className="panel-title"><CircleUserRound size={20} /><div><h2>Your login</h2><p className="subtle">Your role is {roleLabel(access.role)}: {staffRoles.find((role) => role.key === access.role)?.can}.{access.everywhere ? "" : " Because you work at certain locations, you can look at products but not change them, and there are no reports."} Billing, settings and the team belong to the main account of {access.businessName}.</p><p className="subtle">This login is yours alone. Never share it: what you change is written down with your name, and {access.businessName} can see it.</p></div></div>
        <div className="client-control-row">
          <button className="icon-btn" onClick={() => void signOutToLogin()} type="button"><LogOut size={16} /> Log out</button>
          {leaving === "" ? <button className="icon-btn" onClick={() => setLeaving("asking")} type="button">Leave this team</button> : null}
        </div>
        {leaving === "asking" || leaving === "busy" ? <div className="client-control-row"><span>Then you can't open {access.businessName} any more, until they invite you again.</span><button className="icon-btn" disabled={leaving === "busy"} onClick={() => void leave()} type="button">Yes, leave</button><button className="icon-btn" disabled={leaving === "busy"} onClick={() => setLeaving("")} type="button">Stay</button></div> : null}
        {leaving === "failed" ? <div className="auth-error" role="alert">That did not work right now. You are still on the team.</div> : null}
      </section>
      <TwoStepCard why="Keeps your login safe even if somebody learns your password." />
      <p className="subtle staff-made">Runs on {appConfig.companyName}.</p>
    </>
  );
}
