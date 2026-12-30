import { useEffect, useMemo, useState } from "react";
import { Ban, CircleAlert } from "lucide-react";
import { createPortal } from "react-dom";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";
import { ClientJourneySummaryCard } from "./ClientJourneySummaryCard";
import { parseLaunchJourney, type ClientLaunchJourney } from "../lib/clientJourney";
import { siteLookFromRow } from "../lib/firstLook";
import { homeNextStep } from "../lib/homeNextStep";
import { homeWarnings } from "../lib/homeWarnings";
import { PORTAL_CHANGED } from "../lib/portalChanged";
import { appConfig } from "../lib/appConfig";

type BillingSummary = {
  billing_status: string;
  status: string;
  pipeline_stop_reason: string | null;
  notes?: string | null;
  cancelled_at?: string | null;
};

type HealthSummary = {
  health?: string;
  production_url?: string | null;
};

type LoadState = "loading" | "ready" | "error";

// The top of the portal home. One card says what happens now; a warning only shows when something is really wrong.
export function ClientPortalTopCards() {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [billing, setBilling] = useState<BillingSummary | null>(null);
  const [health, setHealth] = useState<HealthSummary | null>(null);
  const [journey, setJourney] = useState<ClientLaunchJourney | null>(null);
  const [lookOpen, setLookOpen] = useState(false);
  const [billingStateLoad, setBillingStateLoad] = useState<LoadState>("loading");
  const [healthStateLoad, setHealthStateLoad] = useState<LoadState>("loading");
  const [summaryError, setSummaryError] = useState("");

  useEffect(() => {
    const portalHeader = document.querySelector(".portal-shell .portal-header");
    if (!portalHeader?.parentElement) return;

    const existingHost = document.getElementById("client-portal-top-cards");
    const nextHost = existingHost || document.createElement("div");
    nextHost.id = "client-portal-top-cards";
    nextHost.className = "client-portal-top-cards";

    if (!existingHost) portalHeader.insertAdjacentElement("afterend", nextHost);
    setHost(nextHost);

    return () => {
      if (!existingHost) nextHost.remove();
    };
  }, []);

  useEffect(() => {
    let active = true;

    async function loadPortalSummaries() {
      if (!isSupabaseConfigured || !supabase) {
        if (!active) return;
        setBillingStateLoad("error");
        setHealthStateLoad("error");
        setSummaryError("Portal status is temporarily unavailable because the service connection is not configured.");
        return;
      }

      const sessionResult = await supabase.auth.getSession();
      const session = sessionResult.data.session;
      if (!session) {
        if (!active) return;
        setBillingStateLoad("error");
        setHealthStateLoad("error");
        setSummaryError("Portal status could not be loaded because there is no active session.");
        return;
      }

      const [billingResult, healthResult, journeyResult, lookResult] = await Promise.all([
        supabase
          .from("clients")
          .select("billing_status,status,pipeline_stop_reason,notes,cancelled_at")
          .eq("auth_user_id", session.user.id)
          .maybeSingle(),
        supabase.rpc("current_client_operational_health"),
        supabase.rpc("current_client_launch_journey"),
        supabase.rpc("current_client_site_look"),
      ]);

      if (!active) return;

      const failures: string[] = [];
      setLookOpen(!lookResult.error && siteLookFromRow(lookResult.data) !== null);

      if (billingResult.error || !billingResult.data) {
        setBilling(null);
        setBillingStateLoad("error");
        failures.push("billing status");
      } else {
        setBilling(billingResult.data as BillingSummary);
        setBillingStateLoad("ready");
      }

      if (healthResult.error || !healthResult.data) {
        setHealth(null);
        setHealthStateLoad("error");
        failures.push("website health");
      } else {
        setHealth(healthResult.data as HealthSummary);
        setHealthStateLoad("ready");
      }

      const parsedJourney = parseLaunchJourney(journeyResult.data);
      if (journeyResult.error || !parsedJourney) {
        setJourney(null);
        failures.push("launch journey");
      } else {
        setJourney(parsedJourney);
      }

      setSummaryError(
        failures.length > 0
          ? `Some portal status could not be verified: ${failures.join(", ")}. Terium is showing those areas as unavailable instead of guessing.`
          : ""
      );
    }

    void loadPortalSummaries();
    // The setup was sent or something else changed on this page: read again, so this card never says the old thing.
    const again = () => { void loadPortalSummaries(); };
    window.addEventListener(PORTAL_CHANGED, again);
    return () => { active = false; window.removeEventListener(PORTAL_CHANGED, again); };
  }, []);

  const effectiveJourney = useMemo(() => {
    if (!journey) return null;

    const signedSetupReceived = billing?.notes?.startsWith("NXQ WEB WEBSITE SETUP REPORT") === true;
    const lifecycleHasSetup = ["intake_received", "needs_owner_review", "approved", "active", "overdue", "frozen", "denied"].includes(billing?.status || "");
    const staleSetupCard = journey.stage_key === "setup" && journey.stage_title === "Complete website setup";

    if (!signedSetupReceived || !lifecycleHasSetup || !staleSetupCard) return journey;

    const accepted = ["approved", "active", "overdue", "frozen"].includes(billing?.status || "");
    const denied = billing?.status === "denied";

    return {
      ...journey,
      stage_key: denied ? "stopped" : accepted ? "plan" : "review",
      stage_title: denied ? "Website setup was not approved" : accepted ? "Website plan in progress" : "Setup is under review",
      stage_detail: denied
        ? (billing?.pipeline_stop_reason || "The project is stopped and no new infrastructure will be created.")
        : accepted
          ? "Terium is turning your approved setup into a protected build plan."
          : "Terium has your signed setup and the owner decision is the next step.",
      progress_percent: denied ? 0 : Math.max(journey.progress_percent, 17),
      attention_required: false,
      next_action: denied
        ? journey.next_action
        : {
            owner: "nxq" as const,
            title: accepted ? "Terium is preparing your website plan" : "Waiting for Terium review",
            detail: accepted
              ? "No action is required unless Terium asks for a specific detail."
              : "Your information was received. You do not need to resubmit it.",
            href: accepted ? "/client/health" : "/client",
          },
      milestones: journey.milestones.map((milestone, index) => index === 0
        ? { ...milestone, status: "complete" as const, detail: "Your signed website setup was received by Terium." }
        : milestone),
      requirements: journey.requirements.map((requirement, index) => index === 0
        ? { ...requirement, status: "complete" as const, detail: "Received by Terium." }
        : requirement),
    } satisfies ClientLaunchJourney;
  }, [billing, journey]);

  if (!host) return null;

  const denied = billingStateLoad === "ready" && billing?.status === "denied";
  const nextStep = denied ? null : homeNextStep(effectiveJourney, health?.production_url, { cancelled: Boolean(billing?.cancelled_at), lookOpen });
  const warnings = denied ? [] : homeWarnings({
    billing: billingStateLoad === "ready" ? billing?.billing_status ?? null : null,
    health: healthStateLoad === "ready" ? health?.health ?? null : null,
    alreadyOnTop: effectiveJourney?.next_action.href ?? "",
  }).filter(() => !billing?.cancelled_at); // a cancelled plan has its own notice

  return createPortal(
    <div className="home-top">
      {summaryError ? <div className="notice-card warning" role="status">{summaryError}</div> : null}
      {denied ? (
        <section className="notice-card portal-decision-notice danger">
          <div className="panel-title">
            <Ban size={20} />
            <div>
              <strong>Website setup was not approved</strong>
              <p>{billing?.pipeline_stop_reason || "Your Terium Web setup request was not approved, so nothing more will be built."}</p>
              <p className="subtle">Think this is a mistake, or have a question? Write to {appConfig.supportEmail}.</p>
            </div>
          </div>
        </section>
      ) : null}
      {nextStep ? <ClientJourneySummaryCard step={nextStep} /> : null}
      {warnings.map((warning) => (
        <section className={`notice-card home-warning ${warning.tone}`} key={warning.href}>
          <CircleAlert aria-hidden size={20} />
          <div><strong>{warning.title}</strong><p>{warning.detail}</p></div>
          <a className="icon-btn" href={warning.href}>{warning.label}</a>
        </section>
      ))}
    </div>,
    host
  );
}
