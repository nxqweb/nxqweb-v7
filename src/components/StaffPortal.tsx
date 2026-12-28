import { useCallback, useEffect, useState, type ReactNode } from "react";
import { CalendarClock, Globe, House, LogOut, Package, ShoppingBag, type LucideIcon } from "lucide-react";
import { mayChange, setStaffNow, staffPageFor, tabsForStaff, type StaffAccess, type StaffTabKey } from "../lib/staffAccess";
import { placeWords } from "../lib/places";
import { staffMark, unmarkStaff } from "../lib/staffConfig";
import { loadStaffAccess, openStaffDoor, STAFF_REFUSED } from "../lib/staffDoor";
import { signOutToLogin } from "../lib/signOut";
import { supabase } from "../lib/supabaseClient";
import { TabPages } from "./PortalBar";
import { StaffHome } from "./StaffHome";
import { StaffShowProducts } from "./StaffShowProducts";
import { TwoStepCard } from "./TwoStepCard";
import "../styles/staff.css";

const icons: Record<StaffTabKey, LucideIcon> = { orders: ShoppingBag, products: Package, bookings: CalendarClock, website: Globe };
type State = "loading" | "unknown" | "gone" | "paused" | StaffAccess;
const refusal: Record<string, string> = {
  staff_not_allowed: "Your role can't do this. Nothing was changed. Ask the main account of the business.",
  staff_other_place: "This belongs to another location now, so nothing was changed. Refresh the page to see what is yours.",
  staff_two_step: "The business now asks for two-step login. Reload this page to set it up.",
  staff_no_access: "Your access has ended or is paused. Nothing was changed. Ask the main account of the business.",
};

// The client portal for a staff member: their own small bar, a start page and only the pages their role reaches. `children` are the normal pages of App.tsx; the database refuses whatever is not theirs.
export function StaffPortal({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>("loading");
  const [refused, setRefused] = useState("");
  const path = window.location.pathname.replace(/(.)\/+$/, "$1");

  const load = useCallback(async () => {
    const session = supabase ? (await supabase.auth.getSession()).data.session : null;
    if (!supabase || !session) { unmarkStaff(); window.location.replace("/portal/login"); return; }
    // Somebody else logged in on this device, for example the main account: open the normal portal.
    if (session.user.id !== staffMark()) { unmarkStaff(); window.location.reload(); return; }
    const found = await loadStaffAccess(supabase);
    if (found === "unknown" || found === "paused") { setState(found); return; }
    if (!found) { setState("gone"); return; }
    openStaffDoor(supabase, (hint) => window.dispatchEvent(new CustomEvent(STAFF_REFUSED, { detail: hint })));
    setStaffNow(found);
    setState(found);
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const tell = (event: Event) => setRefused(refusal[(event as CustomEvent<string>).detail] ?? refusal.staff_not_allowed);
    window.addEventListener(STAFF_REFUSED, tell);
    return () => window.removeEventListener(STAFF_REFUSED, tell);
  }, []);

  if (state === "loading") return <Plain><div className="empty-state" role="status">Loading…</div></Plain>;
  if (state === "unknown") return <Plain><Message title="We could not check your access right now" text="This is usually over in a moment."><button className="wide-btn" onClick={() => { setState("loading"); void load(); }} type="button">Try again</button></Message></Plain>;
  if (state === "paused") return <Plain><Message title="Your access is paused" text="The business paused it, or its plan does not include staff logins right now. Ask the main account of the business." /></Plain>;
  if (state === "gone") return <Plain><Message title="You are not on a team any more" text="The business removed this login, so there is nothing to open here. If that is a mistake, ask them for a new invitation." /></Plain>;
  if (state.needsTwoStep) return (
    <Plain>
      <Message title="One more step" text={`${state.businessName} asks everybody on the team for two-step login. Set it up here, then continue.`}><button className="icon-btn" onClick={() => { setState("loading"); void load(); }} type="button">I have set it up, continue</button></Message>
      <TwoStepCard why="Your password plus a code from an app on your phone." />
    </Plain>
  );

  const page = staffPageFor(state, path);
  if (!page && path !== "/client") { window.location.replace("/client"); return null; }
  return (
    <>
      <StaffBar access={state} path={path} />
      {refused ? <div className="staff-note auth-error" data-testid="staff-refused" role="alert">{refused} <button className="icon-btn" onClick={() => setRefused("")} type="button">OK</button></div> : null}
      {page && !mayChange(page.area) && page.area !== "reports" ? <p className="staff-note notice-card" data-testid="staff-look-only">You can look at this page. Your role can't change anything here.</p> : null}
      {!page ? <StaffHome access={state} /> : page.href === "/client/commerce/live" ? <StaffShowProducts /> : children}
    </>
  );
}

function Plain({ children }: { children: ReactNode }) {
  return <main className="nxq-page"><section className="portal-shell">{children}</section></main>;
}

function Message({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <section className="panel panel-wide" data-testid="staff-message">
      <h1>{title}</h1><p className="subtle">{text}</p>
      <div className="client-control-row">{children}<button className="icon-btn" onClick={() => void signOutToLogin()} type="button"><LogOut size={16} /> Log out</button></div>
    </section>
  );
}

// Clearly not the main portal: the business's own name in front, a "Team" mark and its own color.
function StaffBar({ access, path }: { access: StaffAccess; path: string }) {
  const tabs = tabsForStaff(access);
  const here = tabs.find((tab) => tab.pages.some((page) => page.href === path));
  return (
    <header className="portal-bar portal-bar-client staff-bar">
      <div className="portal-bar-inner">
        <a className="portal-bar-brand" href="/client"><span aria-hidden="true" className="staff-initial">{access.businessName.trim().charAt(0).toUpperCase()}</span><span className="staff-bar-name">{access.businessName}</span><span className="staff-chip">{access.everywhere ? "Team" : placeWords(access.places, access.places.map((place) => place.id))}</span></a>
        <nav aria-label="Your tabs" className="portal-tabs">
          <a aria-current={here ? undefined : "page"} className="portal-tab" href="/client"><House aria-hidden="true" />Home</a>
          {tabs.map(({ key, href, label }) => { const Icon = icons[key]; return <a aria-current={here?.key === key ? "page" : undefined} className="portal-tab" href={href} key={key}><Icon aria-hidden="true" />{label}</a>; })}
        </nav>
        <div className="portal-bar-actions" id="portal-bar-actions" />
      </div>
      {here && here.pages.length > 1 ? <TabPages label={here.label} pages={here.pages} path={path} /> : null}
    </header>
  );
}
