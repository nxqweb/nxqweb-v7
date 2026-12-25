import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { familySlugFromMetadata, flowFamilyFor, productFlowFor } from "../lib/productFlow";
import {
  Bell,
  CalendarClock,
  Globe,
  ListChecks,
  LogOut,
  MessageCircle,
  Paintbrush,
  Pencil,
  RefreshCcw,
  Send,
  UploadCloud,
  X,
} from "lucide-react";
import { ClientCommercePortalTab } from "../components/ClientCommercePortalTab";
import { SitePreviewCard } from "../components/SitePreviewCard";
import { ClientVisitsGraph } from "../components/ClientVisitsGraph";
import { ClientWebsiteSecurity } from "../components/ClientWebsiteSecurity";
import { readMyProducts } from "../lib/myProductsRead";
import { showsProduct } from "../lib/myProducts";
import { ownerBookingGateway } from "../lib/bookingConfig";
import { PortalNeedsYou } from "../components/PortalNeedsYou";
import { PortalFindBar } from "../components/PortalFindBar";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";
import { signupPrefillForSetup } from "../lib/signupPrefill";
import {
  backgroundOptions, briefOptionLines, briefOptionsFromReport, clearDraft, loadDraftSavedAt, pickNewerDraft, colourModeOptions, colourThemeOptions, COLOUR_NOTES_MAX, defaultBriefOptions, hasSignupAnswers, loadDraft, paymentConfirmed,
  REPORT_SOFT_LIMIT, safeReportText, saveDraft, signupAnswerLines, signupAnswersFromMetadata, type BriefDraft, type BackgroundStyle, type LogoSpot, type SiteStyle, type ScrollEffects, type ColourMode, type ColourTheme, type SignupAnswers,
} from "../lib/websiteBrief";
import { loadServerDraft, saveServerDraft } from "../lib/setupDraftServer";
import { OptionalSection } from "../components/OptionalSection";
import { AnswerChips } from "../components/AnswerChips";
import { MissingBuildAnswers } from "../components/MissingBuildAnswers";
import { ServiceDetailsFields } from "../components/ServiceDetailsFields";
import { TownDetailsFields } from "../components/TownDetailsFields";
import { ServicesRead, SetupMissingList, SetupWizardNav, SetupWizardProgress } from "../components/SetupWizardSteps";
import { FIRST_STEP, missingAnswers, normalizeStep, PAGE_WORDS, planPagesSentence, servicesRead, STYLE_WORDS, type SetupStep } from "../lib/setupWizard";
import { NO_PREVIEW_BRAND, PREVIEW_PAGE_LABELS, previewPages, type PreviewBrand } from "../lib/sitePreview";
import { ClientSitePhotos } from "../components/ClientSitePhotos";
import { ClientSiteBrand } from "../components/ClientSiteBrand";
import { brandPreviewUrl, siteBrandGateway } from "../lib/siteBrandConfig";
import { sitePhotosGateway } from "../lib/sitePhotosConfig";
import { createPhotoUploader } from "../lib/sitePhotoUpload";
import { parseLaunchJourney, type ClientLaunchJourney } from "../lib/clientJourney";
import { AssistantChat } from "../components/AssistantChat";
import { PlanPayCard } from "../components/PlanPayCard";
import { paymentRequestMessage } from "../lib/planPayment";
import { activationRequestMessage, suggestedQuestions } from "../lib/assistantAnswers";
import { signOutToLogin } from "../lib/signOut";
import { blockAnswer, inlineReportLines, lineAnswer, NO_SERVICE_AREA, serviceAreaAnswer } from "../lib/setupReportLines";
import { COLON_STAND_IN, REVIEWS_LABEL, reviewsReportText } from "../../supabase/functions/_shared/reviews.mjs";
import { planHasServicePages, SERVICE_DETAILS_LABEL, serviceDetailsReportText } from "../../supabase/functions/_shared/service-pages.mjs";
import { planHasTownPages, TOWN_DETAILS_LABEL, townDetailsReportText } from "../../supabase/functions/_shared/town-pages.mjs";
import { COLON_STAND_IN as LINK_COLON_STAND_IN, CREATOR_LINKS_LABEL, creatorLinksReportText } from "../../supabase/functions/_shared/creator-links.mjs";
import { productTiers } from "../lib/productCatalog";
import { LogoSpotPicker } from "../components/LogoSpotPicker";
import { SiteStylePicker } from "../components/SiteStylePicker";
import { DesignMixer, FoldOut } from "../components/DesignMixer";
import { designFromReport, designReportLines, normalizeDesign, type SiteDesign } from "../../supabase/functions/_shared/design-mixer.mjs";
import { ScrollEffectsPicker } from "../components/ScrollEffectsPicker";
import { appConfig } from "../lib/appConfig";
import { tellPortalChanged } from "../lib/portalChanged";
import "../styles/setup-wizard.css";
import "../styles/client-home.css";

// Loaded only when a client opens the setup wizard: it carries the website template's text.
const SitePreview = lazy(() => import("../components/SitePreview"));

type ClientRow = {
  id: string;
  business_name: string;
  status: string;
  billing_status: string;
  billing_provider: string | null;
  monthly_price: number;
  notes: string | null;
};

type ClientMessageRow = {
  id: string;
  client_id: string | null;
  sender_type: "owner" | "client" | "ai" | "system";
  message: string;
  needs_owner_review: boolean;
  ai_handled: boolean;
  created_at: string;
};

type ProjectRow = {
  id: string;
  client_id: string | null;
  website_status: string;
};

type ClientNotificationRow = {
  id: string;
  subject: string | null;
  body: string;
  created_at: string;
};

type PackageTier = "starter" | "growth" | "intelligence";

// The plan cards in the request form and the "Selected package" lines in the setup report read their wording from the PUBLIC catalog (src/lib/productCatalog.ts) so the two can never
// disagree again. They used to be typed out twice and drifted: the form promised AI-driven optimization and automatic layout suggestions that do not exist, and said
// Growth had no click or scroll reporting while the public page and the live Analytics page said it did. Only the price (a number the form matches against) and the badge stay here.
const catalogTier = (key: PackageTier) => productTiers.find((tier) => tier.key === key)!;

const packageOptions: Record<
  PackageTier,
  {
    label: string;
    price: number;
    badge: string;
    description: string;
    capabilities: string[];
    serviceRules: string[];
  }
> = {
  starter: {
    label: "Starter",
    price: 50,
    badge: "Best Entry",
    description: catalogTier("starter").description,
    capabilities: [...catalogTier("starter").features],
    serviceRules: [
      "Best for businesses that need one clear, polished page",
      "AI may help organize setup details and draft basic website copy",
      "No click tracking, behavior reporting, or advanced SEO campaign included",
      "Owner approval is required before launch",
    ],
  },
  growth: {
    label: "Growth",
    price: 100,
    badge: "Most Popular",
    description: catalogTier("growth").description,
    capabilities: [...catalogTier("growth").features],
    serviceRules: [
      "Best for businesses that want to be found and bring in more inquiries, such as service companies, clinics, restaurants, and professional firms",
      "AI may suggest SEO sections, service-area copy, and monthly content improvements",
      "Page, click and scroll summaries are included; heat-point (mouse) tracking and consent-based behavior insights are not included unless upgraded",
      "Owner approval is required before major changes and launch",
    ],
  },
  intelligence: {
    label: "Intelligence",
    price: 150,
    badge: "Most Advanced",
    description: catalogTier("intelligence").description,
    capabilities: [...catalogTier("intelligence").features],
    serviceRules: [
      "Best for businesses serious about leads, growth, and long-term performance",
      "AI may review behavior signals and recommend layout/content improvements",
      "AI may prepare monthly optimization notes for owner review",
      "Owner approval is required before launch, major copy changes, or risky optimization changes",
    ],
  },
};

const completedSetupStatuses = [
  "intake_received",
  "needs_review",
  "approved",
  "active",
  "overdue",
  "suspended",
  "dormant",
  "archived",
];

function getLatestMoreInfoRequest(notes: string | null | undefined) {
  if (!notes) return "";

  const marker = "NXQ MORE INFO REQUEST";
  const sections = notes.split(marker);
  const latestSection = sections.length > 1 ? sections[sections.length - 1] : "";
  const requestedInfoLine = latestSection
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line.startsWith("Requested info:"));

  return requestedInfoLine?.replace("Requested info:", "").trim() || "";
}

type TargetedMoreInfoRequest = {
  fieldKey: string;
  fieldLabel: string;
  requestedInfo: string;
};

function getLatestTargetedMoreInfoRequest(notes: string | null | undefined): TargetedMoreInfoRequest | null {
  if (!notes) return null;

  const marker = "NXQ TARGETED MORE INFO REQUEST";
  const sections = notes.split(marker);
  const latestSection = sections.length > 1 ? sections[sections.length - 1] : "";

  if (!latestSection.trim()) return null;

  const lines = latestSection
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  const fieldKey =
    lines.find((line) => line.startsWith("Field key:"))?.replace("Field key:", "").trim() || "other";
  const fieldLabel =
    lines.find((line) => line.startsWith("Field label:"))?.replace("Field label:", "").trim() ||
    "Other requested information";
  const requestedInfo =
    lines.find((line) => line.startsWith("Requested info:"))?.replace("Requested info:", "").trim() || "";

  if (!requestedInfo) return null;

  return { fieldKey, fieldLabel, requestedInfo };
}

function parseClientSetupReport(notes: string | null | undefined) {
  if (!notes?.includes("NXQ WEB WEBSITE SETUP REPORT")) {
    return new Map<string, string>();
  }

  const reportOnly = notes.split(/NXQ (?:TARGETED )?MORE INFO REQUEST/)[0] || notes;
  const lines = reportOnly.split("\n");
  const fields = new Map<string, string>();
  let activeLabel = "";
  let activeValue: string[] = [];

  function saveActiveField() {
    if (!activeLabel) return;
    fields.set(activeLabel, activeValue.join("\n").trim().replace(/^Not provided$/i, ""));
  }

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (!line || line === "NXQ WEB WEBSITE SETUP REPORT") continue;

    if (line.endsWith(":")) {
      saveActiveField();
      activeLabel = line.replace(/:$/, "").trim();
      activeValue = [];
      continue;
    }

    const inlineMatch = line.match(/^([^:]+):\s*(.*)$/);
    if (inlineMatch) {
      saveActiveField();
      activeLabel = inlineMatch[1].trim();
      activeValue = [inlineMatch[2].trim()];
      continue;
    }

    if (activeLabel) activeValue.push(line);
  }

  saveActiveField();
  return fields;
}

function getSetupReportValue(fields: Map<string, string>, label: string) {
  return fields.get(label)?.trim() || "";
}

const SETUP_OPEN = "?setup=open";

export function ClientPortal() {
  const [client, setClient] = useState<ClientRow | null>(null);
  const [lifecycle, setLifecycle] = useState<"" | "paused" | "cancelled">(""); // migration 285; any failure (or an older database) shows nothing
  useEffect(() => {
    const clientId = client?.id;
    if (!clientId || !supabase) { setLifecycle(""); return; }
    let live = true;
    void (async () => {
      try {
        const result = await supabase.from("clients").select("paused_at, cancelled_at").eq("id", clientId).maybeSingle();
        const row = result.data as { paused_at: string | null; cancelled_at: string | null } | null;
        if (live) setLifecycle(result.error || !row ? "" : row.cancelled_at ? "cancelled" : row.paused_at ? "paused" : "");
      } catch { if (live) setLifecycle(""); }
    })();
    return () => { live = false; };
  }, [client?.id]);
  const [project, setProject] = useState<ProjectRow | null>(null);
  const [journey, setJourney] = useState<ClientLaunchJourney | null>(null);
  const [messages, setMessages] = useState<ClientMessageRow[]>([]);
  const [notifications, setNotifications] = useState<ClientNotificationRow[]>([]);
  const [messageHasMore, setMessageHasMore] = useState(false);
  const [messagesVerified, setMessagesVerified] = useState(false);
  const [isLoadingOlderMessages, setIsLoadingOlderMessages] = useState(false);
  const [selectedPackage, setSelectedPackage] = useState<PackageTier>("starter");
  // False when the client's price is not Starter, Growth or Intelligence (for example Enterprise, which is arranged by hand). The setup RPC rewrites the client's tier and price from
  // the tier this form sends, so for those clients the form must not submit.
  const [standardPackage, setStandardPackage] = useState(true);
  const [companyScale, setCompanyScale] = useState("Local business");
  const [locationType, setLocationType] = useState("Single location");
  const [locations, setLocations] = useState("");
  const [businessPhone, setBusinessPhone] = useState("");
  const [businessEmail, setBusinessEmail] = useState("");
  const [businessAddress, setBusinessAddress] = useState("");
  const [businessHours, setBusinessHours] = useState("");
  const [emergencyAvailability, setEmergencyAvailability] = useState("");
  const [industry, setIndustry] = useState("");
  const [services, setServices] = useState("");
  const [pagesNeeded, setPagesNeeded] = useState("");
  const [styleDirection, setStyleDirection] = useState("");
  const [brandNotes, setBrandNotes] = useState("");
  const [competitors, setCompetitors] = useState("");
  const [reviewsText, setReviewsText] = useState("");
  const [serviceDetailsText, setServiceDetailsText] = useState("");
  const [townDetailsText, setTownDetailsText] = useState("");
  const [creatorLinksText, setCreatorLinksText] = useState("");
  const [preferredContactMethod, setPreferredContactMethod] = useState("");
  const [urgentLeadRules, setUrgentLeadRules] = useState("");
  const [rejectedJobs, setRejectedJobs] = useState("");
  const [areasNotServed, setAreasNotServed] = useState("");
  const [aiCanAnswer, setAiCanAnswer] = useState("");
  const [aiNeverPromise, setAiNeverPromise] = useState("");
  const [escalationRules, setEscalationRules] = useState("");
  const [agreementAccepted, setAgreementAccepted] = useState(false);
  const [typedSignature, setTypedSignature] = useState("");
  const [colourMode, setColourMode] = useState<ColourMode>(defaultBriefOptions.colourMode);
  const [seoPreference, setSeoPreference] = useState(defaultBriefOptions.seo);
  const [smoothScroll, setSmoothScroll] = useState(defaultBriefOptions.smoothScroll);
  const [colourTheme, setColourTheme] = useState<ColourTheme>(defaultBriefOptions.colourTheme);
  const [background, setBackground] = useState<BackgroundStyle>(defaultBriefOptions.background);
  const [logoSpot, setLogoSpot] = useState<LogoSpot>("mix");
  const [design, setDesign] = useState<SiteDesign>(() => normalizeDesign(null));
  const [siteStyle, setSiteStyle] = useState<SiteStyle>("modern");
  const [scrollEffects, setScrollEffects] = useState<ScrollEffects>("off");
  const [colourNotes, setColourNotes] = useState(defaultBriefOptions.colourNotes);
  const [signupAnswers, setSignupAnswers] = useState<SignupAnswers>({ bestCustomers: "", mainAction: "", proof: "", goal: "", firstPriority: "" });
  // The setup form fills the whole page while it is open, and its address says so: a reload keeps it open and the phone's Back button closes it.
  const [requestOpen, setRequestOpen] = useState(() => window.location.search === SETUP_OPEN);
  const [hasDraft, setHasDraft] = useState(false); // the card says "Continue" instead of starting over
  const [storeSetupStatus, setStoreSetupStatus] = useState<string | null>(null); // only read for a client who bought a store as their main plan
  const [setupStep, setSetupStep] = useState<SetupStep>(FIRST_STEP);
  const [furthestStep, setFurthestStep] = useState<SetupStep>(FIRST_STEP); // steps before this one show a check mark, or a gap when an answer is missing
  const [previewBrand, setPreviewBrand] = useState<PreviewBrand>(NO_PREVIEW_BRAND);
  const [previewOpen, setPreviewOpen] = useState(false); // phones only: wide screens always show the preview beside the form
  const [flowFamily, setFlowFamily] = useState("");
  const [hasBooking, setHasBooking] = useState(false);
  const [hasStore, setHasStore] = useState(false);
  const [homeReady, setHomeReady] = useState(false); // until the account is read, no card guesses what this client still has to do
  const draftReadyFor = useRef("");
  // A draft is written only after the client typed or chose something (otherwise the signup prefill itself would become a "draft" and the Request card would never show again).
  const draftDirty = useRef(false);
  // Draft 35: set by real typing in the setup sheet, so a server draft that arrives late never overwrites what the client is typing right now.
  const typedSinceLoad = useRef(false);
  const serverTimer = useRef<number | undefined>(undefined);
  const [serverSave, setServerSave] = useState<{ state: "idle" | "saved" | "failed"; at: number | null }>({ state: "idle", at: null });
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmittingSetup, setIsSubmittingSetup] = useState(false);
  const [notice, setNotice] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  const signedSetupSubmitted = client ? parseClientSetupReport(client.notes).size > 0 : false;
  const setupComplete = client
    ? completedSetupStatuses.includes(client.status) || signedSetupSubmitted
    : false;
  const rawProjectStage = project?.website_status || client?.status || "loading";
  const projectStage = journey?.stage_key || rawProjectStage;
  const projectStageLabel = journey?.stage_title || formatStatus(rawProjectStage);

  function formatStatus(status: string) {
    return status.replaceAll("_", " ");
  }

  function resetDependentPortalData() {
    setProject(null);
    setJourney(null);
    setMessages([]);
    setMessageHasMore(false);
    setMessagesVerified(false);
    setNotifications([]);
  }

  // keepNotice: the caller just showed a success message ("submitted") that the reload must not erase. keepForms: a background refresh (for example the chat history)
  // must not replace what the client is typing in the setup form or reset their package choice and agreement tick.
  async function loadClientPortalData(options: { keepNotice?: boolean; keepForms?: boolean } = {}) {
    setIsLoading(true);
    if (!options.keepNotice) setNotice("");
    setErrorMessage("");
    setMessagesVerified(false);

    if (!isSupabaseConfigured || !supabase) {
      setIsLoading(false);
      setErrorMessage("The client portal is temporarily unavailable. Please try again later.");
      return;
    }

    try {
      const sessionResult = await supabase.auth.getSession();
      const session = sessionResult.data.session;

      if (!session) {
        window.location.replace("/portal/login");
        return;
      }

      const userId = session.user.id;
      const clientResult = await supabase
        .from("clients")
        .select("id, business_name, status, billing_status, billing_provider, monthly_price, notes")
        .eq("auth_user_id", userId)
        .maybeSingle();

      if (clientResult.error) {
        setErrorMessage("Your client profile could not be loaded right now. No account or project changes were made.");
        setClient(null);
        resetDependentPortalData();
        return;
      }

      if (!clientResult.data) {
        setErrorMessage(
          "No client profile is linked to this login yet. Try signing out and creating a client account again."
        );
        setClient(null);
        resetDependentPortalData();
        return;
      }

      const loadedClient = clientResult.data as ClientRow;
      setClient(loadedClient);

      const matchingPackage =
        Object.entries(packageOptions).find(([, option]) => option.price === Number(loadedClient.monthly_price))?.[0] ||
        "starter";
      setStandardPackage(Object.values(packageOptions).some((option) => option.price === Number(loadedClient.monthly_price)));
      setSelectedPackage(matchingPackage as PackageTier); // always the real plan: it is not a form choice any more, so it never waits for keepForms

      const setupFields = parseClientSetupReport(loadedClient.notes);
      if (setupFields.size > 0 && options.keepForms) {
        // leave every form exactly as the client has it
      } else if (setupFields.size > 0) {
        // The plan is NOT read back from the saved report: it always follows the client's real plan (set above from monthly_price), so a resubmission can never switch it.
        setCompanyScale(getSetupReportValue(setupFields, "Company scale") || "Local business");
        setLocationType(getSetupReportValue(setupFields, "Location setup") || "Single location");
        setLocations(getSetupReportValue(setupFields, "Locations"));
        setBusinessPhone(getSetupReportValue(setupFields, "Business phone"));
        setBusinessEmail(getSetupReportValue(setupFields, "Business email"));
        setBusinessAddress(getSetupReportValue(setupFields, "Business address"));
        setBusinessHours(getSetupReportValue(setupFields, "Business hours"));
        setEmergencyAvailability(getSetupReportValue(setupFields, "Emergency / after-hours availability"));
        setIndustry(getSetupReportValue(setupFields, "Industry"));
        setServices(getSetupReportValue(setupFields, "Services / products"));
        setPagesNeeded(getSetupReportValue(setupFields, "Pages / sections needed"));
        setStyleDirection(getSetupReportValue(setupFields, "Style direction"));
        setBrandNotes(getSetupReportValue(setupFields, "Brand difference / positioning"));
        setCompetitors(getSetupReportValue(setupFields, "Competitors / examples"));
        setReviewsText(getSetupReportValue(setupFields, REVIEWS_LABEL).replaceAll(COLON_STAND_IN, ":"));
        setServiceDetailsText(getSetupReportValue(setupFields, SERVICE_DETAILS_LABEL).replaceAll(COLON_STAND_IN, ":"));
        setTownDetailsText(getSetupReportValue(setupFields, TOWN_DETAILS_LABEL).replaceAll(COLON_STAND_IN, ":"));
        setCreatorLinksText(getSetupReportValue(setupFields, CREATOR_LINKS_LABEL).replaceAll(LINK_COLON_STAND_IN, ":"));
        setPreferredContactMethod(getSetupReportValue(setupFields, "Preferred contact method"));
        setUrgentLeadRules(getSetupReportValue(setupFields, "Urgent lead rules"));
        setRejectedJobs(getSetupReportValue(setupFields, "Jobs / customers to reject"));
        setAreasNotServed(getSetupReportValue(setupFields, "Areas not served"));
        setAiCanAnswer(getSetupReportValue(setupFields, "Assistant can answer"));
        setAiNeverPromise(getSetupReportValue(setupFields, "Assistant should never promise"));
        setEscalationRules(getSetupReportValue(setupFields, "Escalation rules"));
        setTypedSignature(getSetupReportValue(setupFields, "Typed signature"));
        const savedOptions = briefOptionsFromReport((label) => getSetupReportValue(setupFields, label));
        setColourMode(savedOptions.colourMode);
        setSeoPreference(savedOptions.seo);
        setSmoothScroll(savedOptions.smoothScroll);
        setColourTheme(savedOptions.colourTheme);
        setBackground(savedOptions.background);
        setLogoSpot(savedOptions.logoSpot ?? "mix");
        setDesign(designFromReport((label) => getSetupReportValue(setupFields, label)));
        setSiteStyle(savedOptions.siteStyle ?? "modern");
        setScrollEffects(savedOptions.scrollEffects ?? "off");
        setColourNotes(savedOptions.colourNotes);
        setAgreementAccepted(false);
      } else {
        // First visit: start from what the client already told us at signup instead of an empty sheet. Never overwrites typing.
        const prefill = signupPrefillForSetup(session.user.user_metadata, session.user.email);
        setServices((current) => current || prefill.services);
        setLocations((current) => current || prefill.locations);
        setBusinessEmail((current) => current || prefill.businessEmail);
        setIndustry((current) => current || prefill.industry);
        setBusinessPhone((current) => current || prefill.businessPhone);
      }
      setSignupAnswers(signupAnswersFromMetadata(session.user.user_metadata));
      if (setupFields.size === 0 && draftReadyFor.current !== loadedClient.id) {
        // A brief that was started but not submitted comes back exactly as the client left it (typing always wins over signup answers).
        const draft = loadDraft(loadedClient.id);
        applyDraft(draft);
        if (Object.keys(draft).length > 0) { draftDirty.current = true; setHasDraft(true); }
        // Draft 35: the same sheet may have been filled in on another device. The draft saved last wins; typing that already started always wins.
        if (supabase) {
          const localAt = loadDraftSavedAt(loadedClient.id);
          void loadServerDraft(supabase).then((server) => {
            if (typedSinceLoad.current) return;
            if (pickNewerDraft({ local: draft, localAt, server: server.draft, serverAt: server.savedAt }) !== "server") return;
            applyDraft(server.draft);
            draftDirty.current = true; setHasDraft(true);
            setServerSave({ state: "saved", at: server.savedAt });
          }, () => undefined);
        }
      }
      draftReadyFor.current = loadedClient.id;

      // What the client has on their account decides which request card fits. Everything below is independent, so it is asked for at the same time.
      const [products, projectResult, journeyResult, messageResult, notificationResult] = await Promise.all([
        readMyProducts(),
        supabase
          .from("projects")
          .select("id, client_id, website_status")
          .eq("client_id", loadedClient.id)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase.rpc("current_client_launch_journey"),
        supabase.rpc("current_client_message_page", {
          target_limit: 50,
          target_cursor_created_at: null,
          target_cursor_id: null,
        }),
        // recipient_kind is filtered explicitly here, not left to RLS alone:
        // client_read_own_notifications only checks client_id ownership, so an
        // owner-facing row about this same client (e.g. a billing freeze
        // review, worded for Terium, not the client) would otherwise also match.
        supabase
          .from("notification_deliveries")
          .select("id,subject,body,created_at")
          .eq("client_id", loadedClient.id)
          .eq("recipient_kind", "client")
          .order("created_at", { ascending: false })
          .limit(3),
      ]);
      setFlowFamily(flowFamilyFor(products, familySlugFromMetadata(session.user.user_metadata)));
      setHasStore(products.known && showsProduct(products, "commerce"));
      setHasBooking(products.known && showsProduct(products, "booking") && Boolean(ownerBookingGateway));

      if (projectResult.error) {
        setErrorMessage("Some project status information could not be verified. No project changes were made.");
        setProject(null);
      } else {
        setProject((projectResult.data as ProjectRow) || null);
      }

      if (journeyResult.error) {
        setErrorMessage("Some project journey information could not be verified. No project changes were made.");
        setJourney(null);
      } else {
        setJourney(parseLaunchJourney(journeyResult.data));
      }

      const messageRows = messageResult.data || [];
      if (messageResult.error || !Array.isArray(messageRows)) {
        setErrorMessage("Message history could not be loaded right now. No messages were changed.");
        setMessages([]);
        setMessageHasMore(false);
        setMessagesVerified(false);
      } else {
        const messagePage = messageRows as ClientMessageRow[];
        setMessages(messagePage);
        setMessageHasMore(messagePage.length === 50);
        setMessagesVerified(true);
      }

      if (!notificationResult.error) {
        setNotifications((notificationResult.data || []) as ClientNotificationRow[]);
      }
      setHomeReady(true);
    } catch {
      setErrorMessage("The client portal could not be loaded right now. No account or project changes were made.");
      resetDependentPortalData();
    } finally {
      setIsLoading(false);
    }
  }

  // Puts a saved setup draft back into the form (from this device, or from the account once draft 35 is live). Only fields the draft has are touched.
  function applyDraft(draft: BriefDraft) {
    const text = (key: keyof BriefDraft) => (typeof draft[key] === "string" ? (draft[key] as string) : "");
    if (text("companyScale")) setCompanyScale(text("companyScale"));
    if (text("locationType")) setLocationType(text("locationType"));
    if (text("locations")) setLocations(text("locations"));
    if (text("businessPhone")) setBusinessPhone(text("businessPhone"));
    if (text("businessEmail")) setBusinessEmail(text("businessEmail"));
    if (text("businessAddress")) setBusinessAddress(text("businessAddress"));
    if (text("businessHours")) setBusinessHours(text("businessHours"));
    if (text("emergencyAvailability")) setEmergencyAvailability(text("emergencyAvailability"));
    if (text("industry")) setIndustry(text("industry"));
    if (text("services")) setServices(text("services"));
    if (text("pagesNeeded")) setPagesNeeded(text("pagesNeeded"));
    if (text("styleDirection")) setStyleDirection(text("styleDirection"));
    if (text("brandNotes")) setBrandNotes(text("brandNotes"));
    if (text("competitors")) setCompetitors(text("competitors"));
    if (text("preferredContactMethod")) setPreferredContactMethod(text("preferredContactMethod"));
    if (text("urgentLeadRules")) setUrgentLeadRules(text("urgentLeadRules"));
    if (text("rejectedJobs")) setRejectedJobs(text("rejectedJobs"));
    if (text("areasNotServed")) setAreasNotServed(text("areasNotServed"));
    if (text("aiCanAnswer")) setAiCanAnswer(text("aiCanAnswer"));
    if (text("aiNeverPromise")) setAiNeverPromise(text("aiNeverPromise"));
    if (text("escalationRules")) setEscalationRules(text("escalationRules"));
    if (text("reviewsText")) setReviewsText(text("reviewsText"));
    if (text("serviceDetailsText")) setServiceDetailsText(text("serviceDetailsText"));
    if (text("townDetailsText")) setTownDetailsText(text("townDetailsText"));
    if (text("creatorLinksText")) setCreatorLinksText(text("creatorLinksText"));
    if (draft.colourMode) setColourMode(draft.colourMode);
    if (typeof draft.seo === "boolean") setSeoPreference(draft.seo);
    if (typeof draft.smoothScroll === "boolean") setSmoothScroll(draft.smoothScroll);
    if (draft.colourTheme) setColourTheme(draft.colourTheme);
    if (draft.background) setBackground(draft.background);
    if (draft.logoSpot) setLogoSpot(draft.logoSpot);
    if (draft.design) setDesign(draft.design);
    if (draft.siteStyle) setSiteStyle(draft.siteStyle);
    if (draft.scrollEffects) setScrollEffects(draft.scrollEffects);
    if (draft.colourNotes) setColourNotes(draft.colourNotes);
    if (draft.step) goToStep(normalizeStep(draft.step));
  }

  function goToStep(next: SetupStep) {
    setSetupStep(next);
    setFurthestStep((current) => (next > current ? next : current));
  }

  function openSetup() {
    window.history.pushState(null, "", `/client${SETUP_OPEN}`);
    setRequestOpen(true);
    window.scrollTo(0, 0);
  }

  // Everything typed is already saved as it was typed, so closing never loses an answer.
  function closeSetup() {
    if (draftDirty.current) setHasDraft(true);
    window.history.replaceState(null, "", "/client");
    setRequestOpen(false);
    window.scrollTo(0, 0);
  }

  useEffect(() => {
    const follow = () => {
      if (draftDirty.current) setHasDraft(true);
      setRequestOpen(window.location.search === SETUP_OPEN);
    };
    window.addEventListener("popstate", follow);
    return () => window.removeEventListener("popstate", follow);
  }, []);

  // Opens the step that holds an answer and puts the cursor in it (the step has to be on screen before it can take focus).
  function openAnswer(answer: { step: SetupStep; fieldId: string }) {
    goToStep(answer.step);
    window.setTimeout(() => {
      const field = document.getElementById(answer.fieldId);
      field?.focus({ preventScroll: true });
      field?.scrollIntoView({ block: "center" });
    }, 60);
  }

  // One-tap answers do not count as typing for the browser, so the draft is told by hand.
  function tapAnswer(set: (next: string) => void) {
    return (next: string) => { draftDirty.current = true; typedSinceLoad.current = true; set(next); };
  }

  const planActive = paymentConfirmed(client?.billing_status);
  const flow = productFlowFor(flowFamily);

  // A store has its own setup page, so the website setup never counts as sent for a store client. Their store setup decides whether the request card is still needed.
  useEffect(() => {
    if (flow.family !== "commerce" || !supabase) return;
    let live = true;
    void supabase.rpc("get_my_commerce_access").then((result) => {
      const status = (result.data as { setup_status?: unknown } | null)?.setup_status;
      if (live && !result.error && typeof status === "string") setStoreSetupStatus(status);
    }, () => undefined);
    return () => { live = false; };
  }, [flow.family]);
  const storeSetupSent = flow.family === "commerce" && ["submitted", "approved", "archived"].includes(storeSetupStatus ?? "");

  useEffect(() => {
    if (!client || setupComplete || draftReadyFor.current !== client.id || !draftDirty.current) return;
    const timer = window.setTimeout(() => {
      const draft = {
        companyScale, locationType, locations, businessPhone, businessEmail, businessAddress, businessHours, emergencyAvailability, industry, services,
        step: setupStep, pagesNeeded, styleDirection, brandNotes, competitors, preferredContactMethod, urgentLeadRules, rejectedJobs, areasNotServed, aiCanAnswer,
        aiNeverPromise, escalationRules, reviewsText, serviceDetailsText, townDetailsText, creatorLinksText, design, colourMode, seo: seoPreference, smoothScroll, colourTheme, background, logoSpot, siteStyle, scrollEffects, colourNotes,
      };
      saveDraft(client.id, draft);
      // Draft 35: also save to the account (after a short pause in typing), so the sheet can be finished on any device.
      if (supabase && typedSinceLoad.current) {
        window.clearTimeout(serverTimer.current);
        serverTimer.current = window.setTimeout(() => {
          if (!supabase) return;
          void saveServerDraft(supabase, draft).then((at) => setServerSave({ state: "saved", at: at ?? Date.now() }), () => setServerSave((current) => ({ state: "failed", at: current.at })));
        }, 1500);
      }
    }, 500);
    return () => window.clearTimeout(timer);
  }, [client, setupComplete, companyScale, locationType, locations, businessPhone, businessEmail, businessAddress, businessHours, emergencyAvailability, industry, services,
    pagesNeeded, styleDirection, brandNotes, competitors, preferredContactMethod, urgentLeadRules, rejectedJobs, areasNotServed, aiCanAnswer, aiNeverPromise,
    escalationRules, reviewsText, serviceDetailsText, townDetailsText, creatorLinksText, design, colourMode, seoPreference, smoothScroll, colourTheme, background, logoSpot, siteStyle, scrollEffects, colourNotes, setupStep]);

  const missingSetupAnswers = missingAnswers({ industry, services, brandNotes, locations: serviceAreaAnswer(locations, locationType), businessPhone, styleDirection, pagesNeeded });
  // The preview draws the business website template, so it is only shown to clients whose site is built from it. Plans arranged by hand get every page the template has.
  const showSitePreview = flow.family === "business";
  const previewTier = standardPackage ? selectedPackage : "enterprise";
  const planPageLabels = previewPages({ services, industry, tierKey: previewTier }).map((page) => PREVIEW_PAGE_LABELS[page]);

  const siteServices = servicesRead(services).shown;
  const serviceDetailsReport = safeReportText(serviceDetailsReportText(serviceDetailsText, siteServices));
  const townDetailsReport = safeReportText(townDetailsReportText(townDetailsText));

  const leadAndAssistantHaveContent = [preferredContactMethod, urgentLeadRules, rejectedJobs, areasNotServed, aiCanAnswer, aiNeverPromise, escalationRules].some((value) => value.trim());

  // Audit P0: a refused setup used to show its error about 4,000 px above the button, so it looked like nothing happened. The same message now
  // also appears right above the button and is scrolled into view.
  const [setupTried, setSetupTried] = useState(false);
  const setupErrorRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (setupTried && errorMessage) setupErrorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }); }, [setupTried, errorMessage]);

  async function submitWebsiteSetup() {
    setNotice("");
    setErrorMessage("");
    setSetupTried(true);

    if (!supabase) {
      setErrorMessage("Website setup is temporarily unavailable. Please try again later.");
      return;
    }

    if (!client) {
      setErrorMessage("Your client profile must be loaded before website setup can be submitted.");
      return;
    }

    const selectedPlan = packageOptions[selectedPackage];
    const selectedPlanCapabilities = selectedPlan.capabilities.join("\n- ");
    const selectedPlanRules = selectedPlan.serviceRules.join("\n- ");
    const cleanIndustry = safeReportText(industry.trim());
    const cleanServices = blockAnswer(safeReportText(services.trim()));
    const cleanPagesNeeded = blockAnswer(safeReportText(pagesNeeded.trim()));
    const cleanStyleDirection = safeReportText(styleDirection.trim());
    const cleanBrandNotes = blockAnswer(safeReportText(brandNotes.trim()));
    const cleanLocations = serviceAreaAnswer(safeReportText(locations.trim()), locationType);
    const cleanBusinessPhone = lineAnswer(safeReportText(businessPhone.trim()));
    const cleanBusinessEmail = lineAnswer(safeReportText(businessEmail.trim()));
    const cleanBusinessAddress = lineAnswer(safeReportText(businessAddress.trim()));
    const cleanBusinessHours = lineAnswer(safeReportText(businessHours.trim()));
    const cleanEmergencyAvailability = lineAnswer(safeReportText(emergencyAvailability.trim()));
    const cleanCompetitors = blockAnswer(safeReportText(competitors.trim()));
    const cleanPreferredContactMethod = lineAnswer(safeReportText(preferredContactMethod.trim()));
    const cleanUrgentLeadRules = lineAnswer(safeReportText(urgentLeadRules.trim()));
    const cleanRejectedJobs = lineAnswer(safeReportText(rejectedJobs.trim()));
    const cleanAreasNotServed = lineAnswer(safeReportText(areasNotServed.trim()));
    const cleanAiCanAnswer = lineAnswer(safeReportText(aiCanAnswer.trim()));
    const cleanAiNeverPromise = lineAnswer(safeReportText(aiNeverPromise.trim()));
    const cleanEscalationRules = lineAnswer(safeReportText(escalationRules.trim()));
    const cleanSignature = safeReportText(typedSignature.trim());
    const previousMoreInfoRequest = getLatestMoreInfoRequest(client.notes);
    const isMoreInfoResubmission = Boolean(previousMoreInfoRequest);

    if (!paymentConfirmed(client.billing_status)) return setErrorMessage("Your plan has to be active before you can request your website. Terium confirms payment by hand for now. Paid already? Press the I have paid button above and a person will switch it on. Everything you typed here is kept.");
    if (!standardPackage) return setErrorMessage("Your plan is arranged by hand, so this form cannot send it (it would change your plan by mistake). Ask the Terium assistant below and send your question to the team, and we will set up your website with you.");
    if (!cleanIndustry) return setErrorMessage("Enter the client's industry before submitting.");
    if (cleanIndustry.length < 2 || cleanIndustry.length > 120) return setErrorMessage("Industry must be between 2 and 120 characters, for example plumbing or tree service.");
    if (!cleanServices) return setErrorMessage("Enter the services/products this website needs to explain.");
    if (!cleanLocations) return setErrorMessage("Enter the town or area you work in (or pick National / online under Location setup). Your website and Google use it.");
    if (!cleanBusinessPhone) return setErrorMessage("Enter your business phone. We cannot start building your website without it.");
    if (!cleanPagesNeeded) return setErrorMessage("Enter the pages or sections the website needs.");
    if (!cleanStyleDirection) return setErrorMessage("Enter the style direction for the website.");
    if (!cleanBrandNotes) return setErrorMessage("Enter what makes this business different.");
    if (!agreementAccepted) return setErrorMessage("You must accept the website agreement acknowledgment before submitting.");
    if (!cleanSignature) return setErrorMessage("Type your full name as your signature before submitting.");

    setIsSubmittingSetup(true);

    try {
      const setupReport = [
        `NXQ WEB WEBSITE SETUP REPORT`,
        ``,
        `Client: ${client.business_name}`,
        `Selected package: ${selectedPlan.label} - $${selectedPlan.price}/mo`,
        `Package badge: ${selectedPlan.badge}`,
        ``,
        `Selected package capabilities:`,
        `- ${selectedPlanCapabilities}`,
        ``,
        `Package AI/service rules:`,
        `- ${selectedPlanRules}`,
        ``,
        `Company scale: ${companyScale}`,
        `Location setup: ${locationType}`,
        `Locations: ${cleanLocations}`,
        `Business phone: ${cleanBusinessPhone}`,
        `Business email: ${cleanBusinessEmail || "Not provided"}`,
        `Business address: ${cleanBusinessAddress || "Not provided"}`,
        `Business hours: ${cleanBusinessHours || "Not provided"}`,
        `Emergency / after-hours availability: ${cleanEmergencyAvailability || "Not provided"}`,
        `Industry: ${cleanIndustry}`,
        ``,
        `Services / products:`,
        cleanServices,
        ``,
        `Pages / sections needed:`,
        cleanPagesNeeded,
        ``,
        ...inlineReportLines("Style direction", cleanStyleDirection),
        ``,
        `Brand difference / positioning:`,
        cleanBrandNotes,
        ``,
        `Competitors / examples:`,
        cleanCompetitors || "Not provided",
        ``,
        `${REVIEWS_LABEL}:`,
        reviewsReportText(reviewsText) || "Not provided",
        ``,
        `${SERVICE_DETAILS_LABEL}:`,
        serviceDetailsReport || "Not provided",
        `${TOWN_DETAILS_LABEL}:`,
        townDetailsReport || "Not provided",
        ``,
        `${CREATOR_LINKS_LABEL}:`,
        creatorLinksReportText(creatorLinksText) || "Not provided",
        ``,
        ...designReportLines(design),
        ...briefOptionLines({ colourMode, seo: seoPreference, smoothScroll, colourTheme, background, colourNotes, logoSpot, siteStyle, scrollEffects }),
        ...signupAnswerLines(signupAnswers),
        ``,
        `Lead handling rules:`,
        `Preferred contact method: ${cleanPreferredContactMethod || "Not provided"}`,
        `Urgent lead rules: ${cleanUrgentLeadRules || "Not provided"}`,
        `Jobs / customers to reject: ${cleanRejectedJobs || "Not provided"}`,
        `Areas not served: ${cleanAreasNotServed || "Not provided"}`,
        ``,
        `Website assistant rules:`,
        `Assistant can answer: ${cleanAiCanAnswer || "Not provided"}`,
        `Assistant should never promise: ${cleanAiNeverPromise || "Not provided"}`,
        `Escalation rules: ${cleanEscalationRules || "Not provided"}`,
        ``,
        `Agreement accepted: Yes`,
        `Typed signature: ${cleanSignature}`,
        `Signature date: ${new Date().toISOString()}`,
        ``,
        `Payment note: Client understands payment/subscription activation will be required before final website access/live service in a later billing step.`,
      ].join("\n");

      if (setupReport.length > REPORT_SOFT_LIMIT) {
        setErrorMessage("Your answers are too long to send in one piece. Please shorten the longest boxes (for example Services, Pages and Style), then send again. Nothing you typed was lost.");
        return;
      }

      const setupResult = await supabase.rpc("submit_current_client_website_setup", {
        target_setup_report: setupReport,
        target_tier_key: selectedPackage,
        target_business_type: cleanIndustry,
        target_service_area: cleanLocations.slice(0, 500),
        target_submission_kind: isMoreInfoResubmission ? "resubmission" : "initial",
        target_requested_field_key: null,
        target_requested_field_label: null,
        target_requested_info: previousMoreInfoRequest || null,
        target_client_answer: null,
      });

      if (setupResult.error) {
        setErrorMessage("Website setup could not be submitted. Nothing was approved, published, or activated.");
        return;
      }

      setNotice(
        isMoreInfoResubmission
          ? "Sent. Your team has your changes and checks them now."
          : "Sent. Your team has your answers and checks them now."
      );
      setAgreementAccepted(false);
      setTypedSignature("");
      clearDraft(client.id);
      window.clearTimeout(serverTimer.current);
      if (supabase) void saveServerDraft(supabase, {}).catch(() => undefined); // the sheet was sent: the saved draft is no longer needed
      await loadClientPortalData({ keepNotice: true });
      closeSetup();
      tellPortalChanged();
    } catch {
      setErrorMessage("Website setup could not be submitted. Nothing was approved, published, or activated.");
    } finally {
      setIsSubmittingSetup(false);
    }
  }

  function getTargetedFieldValue(fieldKey: string) {
    switch (fieldKey) {
      case "preferred_contact_method": return preferredContactMethod.trim();
      case "emergency_availability": return emergencyAvailability.trim();
      case "business_hours": return businessHours.trim();
      case "locations": return locations.trim();
      case "services": return services.trim();
      case "pages_needed": return pagesNeeded.trim();
      case "style_direction": return styleDirection.trim();
      case "assistant_rules":
        return [
          `Assistant can answer: ${aiCanAnswer.trim() || "Not provided"}`,
          `Assistant should never promise: ${aiNeverPromise.trim() || "Not provided"}`,
          `Escalation rules: ${escalationRules.trim() || "Not provided"}`,
        ].join("\n");
      default: return brandNotes.trim();
    }
  }

  function getTargetedFieldControl(request: TargetedMoreInfoRequest) {
    switch (request.fieldKey) {
      case "preferred_contact_method":
        return { label: "Preferred contact method", value: preferredContactMethod, onChange: setPreferredContactMethod, placeholder: "Example: Phone calls for urgent jobs, text for quick questions, email for non-urgent follow-up." };
      case "emergency_availability":
        return { label: "Emergency / after-hours availability", value: emergencyAvailability, onChange: setEmergencyAvailability, placeholder: "Example: 24/7 emergency calls available, or no emergency service." };
      case "business_hours":
        return { label: "Business hours", value: businessHours, onChange: setBusinessHours, placeholder: "Example: Monday-Friday 8am-5pm, Saturday by appointment, Sunday closed except emergencies." };
      case "locations":
        return { label: "Locations or service areas", value: locations, onChange: setLocations, placeholder: "Example: Sacramento CA, Roseville CA, Folsom CA, and nearby areas." };
      case "services":
        return { label: "Services / products", value: services, onChange: setServices, placeholder: "Example: List each service, product, or offer the website should explain." };
      case "pages_needed":
        return { label: "Pages or sections needed", value: pagesNeeded, onChange: setPagesNeeded, placeholder: "Example: Home, About, Services, Gallery, Reviews, Service Areas, Contact, Request a Quote." };
      case "style_direction":
        return { label: "Website style direction", value: styleDirection, onChange: setStyleDirection, placeholder: "Example: Premium, dark, modern, trustworthy, local, bold, clean, professional." };
      case "assistant_rules":
        // one box shows all three joined: typing replaces them as ONE text (otherwise every keystroke copied the other two back into the first)
        return { label: "Website assistant rules", value: [aiCanAnswer, aiNeverPromise, escalationRules].filter(Boolean).join("\n\n"), onChange: (value: string) => { setAiCanAnswer(value); setAiNeverPromise(""); setEscalationRules(""); }, placeholder: "Tell us what the website assistant can answer, should never promise, and should escalate." };
      default:
        return { label: "Other requested information", value: brandNotes, onChange: setBrandNotes, placeholder: "Add the requested missing information here." };
    }
  }

  async function submitTargetedMoreInfoUpdate(request: TargetedMoreInfoRequest) {
    setNotice("");
    setErrorMessage("");

    if (!supabase) {
      setErrorMessage("Requested updates are temporarily unavailable. Please try again later.");
      return;
    }
    if (!client) {
      setErrorMessage("Your client profile must be loaded before an update can be submitted.");
      return;
    }
    if (!standardPackage) {
      setErrorMessage("Your plan is arranged by hand, so this form cannot send it (it would change your plan by mistake). Ask the Terium assistant below and send your question to the team, and we will set up your website with you.");
      return;
    }

    const selectedPlan = packageOptions[selectedPackage];
    const selectedPlanCapabilities = selectedPlan.capabilities.join("\n- ");
    const selectedPlanRules = selectedPlan.serviceRules.join("\n- ");
    const targetedAnswer = safeReportText(getTargetedFieldValue(request.fieldKey));
    const t = (value: string) => safeReportText(value.trim());
    const line = (value: string) => lineAnswer(t(value));
    const block = (value: string) => blockAnswer(t(value));
    const serviceArea = serviceAreaAnswer(t(locations), locationType) || NO_SERVICE_AREA;

    if (!targetedAnswer) {
      setErrorMessage(`Please answer: ${request.fieldLabel}`);
      return;
    }
    if (targetedAnswer.length > 5000) {
      setErrorMessage("Your answer is too long (the limit is 5000 characters). Please shorten it and send again.");
      return;
    }

    setIsSubmittingSetup(true);

    try {
      const setupReport = [
        `NXQ WEB WEBSITE SETUP REPORT`,
        ``,
        `Client: ${client.business_name}`,
        `Selected package: ${selectedPlan.label} - $${selectedPlan.price}/mo`,
        `Package badge: ${selectedPlan.badge}`,
        ``,
        `Selected package capabilities:`,
        `- ${selectedPlanCapabilities}`,
        ``,
        `Package AI/service rules:`,
        `- ${selectedPlanRules}`,
        ``,
        `Company scale: ${companyScale}`,
        `Location setup: ${locationType}`,
        `Locations: ${serviceArea}`,
        `Business phone: ${line(businessPhone) || "Not provided"}`,
        `Business email: ${line(businessEmail) || "Not provided"}`,
        `Business address: ${line(businessAddress) || "Not provided"}`,
        `Business hours: ${line(businessHours) || "Not provided"}`,
        `Emergency / after-hours availability: ${line(emergencyAvailability) || "Not provided"}`,
        `Industry: ${t(industry) || "Not provided"}`,
        ``,
        `Services / products:`, block(services) || "Not provided",
        ``,
        `Pages / sections needed:`, block(pagesNeeded) || "Not provided",
        ``,
        ...inlineReportLines("Style direction", t(styleDirection)),
        ``,
        `Brand difference / positioning:`, block(brandNotes) || "Not provided",
        ``,
        `Competitors / examples:`, block(competitors) || "Not provided",
        ``,
        `${REVIEWS_LABEL}:`, reviewsReportText(reviewsText) || "Not provided",
        ``, `${SERVICE_DETAILS_LABEL}:`, serviceDetailsReport || "Not provided", ``, `${TOWN_DETAILS_LABEL}:`, townDetailsReport || "Not provided",
        ``, `${CREATOR_LINKS_LABEL}:`, creatorLinksReportText(creatorLinksText) || "Not provided",
        ``,
        ...designReportLines(design),
        ...briefOptionLines({ colourMode, seo: seoPreference, smoothScroll, colourTheme, background, colourNotes, logoSpot, siteStyle, scrollEffects }),
        ...signupAnswerLines(signupAnswers),
        ``,
        `Lead handling rules:`,
        `Preferred contact method: ${line(preferredContactMethod) || "Not provided"}`,
        `Urgent lead rules: ${line(urgentLeadRules) || "Not provided"}`,
        `Jobs / customers to reject: ${line(rejectedJobs) || "Not provided"}`,
        `Areas not served: ${line(areasNotServed) || "Not provided"}`,
        ``,
        `Website assistant rules:`,
        `Assistant can answer: ${line(aiCanAnswer) || "Not provided"}`,
        `Assistant should never promise: ${line(aiNeverPromise) || "Not provided"}`,
        `Escalation rules: ${line(escalationRules) || "Not provided"}`,
        ``,
        `Agreement accepted: Yes`,
        `Typed signature: ${typedSignature.trim() || "Previously verified on the original setup submission"}`,
        `Agreement evidence: Preserved from the original signed setup report.`,
        ``,
        `Targeted more info response:`,
        `Requested field: ${request.fieldLabel}`,
        `Requested info: ${request.requestedInfo}`,
        `Client answer: ${targetedAnswer}`,
        `Response date: ${new Date().toISOString()}`,
      ].join("\n");

      const setupResult = await supabase.rpc("submit_current_client_website_setup", {
        target_setup_report: setupReport,
        target_tier_key: selectedPackage,
        target_business_type: (t(industry) || "Website Client").slice(0, 120),
        target_service_area: serviceArea.slice(0, 500),
        target_submission_kind: "targeted",
        target_requested_field_key: request.fieldKey,
        target_requested_field_label: request.fieldLabel,
        target_requested_info: request.requestedInfo,
        target_client_answer: targetedAnswer,
      });

      if (setupResult.error) {
        setErrorMessage("The requested update could not be submitted. The previous setup remains unchanged.");
        return;
      }

      setNotice("Requested update submitted. We will review your answer.");
      await loadClientPortalData({ keepNotice: true });
      tellPortalChanged();
    } catch {
      setErrorMessage("The requested update could not be submitted. The previous setup remains unchanged.");
    } finally {
      setIsSubmittingSetup(false);
    }
  }

  async function loadOlderMessages() {
    if (!supabase || messages.length === 0 || isLoadingOlderMessages) return;

    const cursor = messages[messages.length - 1];
    setIsLoadingOlderMessages(true);
    setErrorMessage("");

    try {
      const result = await supabase.rpc("current_client_message_page", {
        target_limit: 50,
        target_cursor_created_at: cursor.created_at,
        target_cursor_id: cursor.id,
      });

      if (result.error) throw result.error;

      const rows = result.data || [];
      if (!Array.isArray(rows)) throw new Error("Unexpected message page.");
      const page = rows as ClientMessageRow[];
      setMessages((current) => [...current, ...page]);
      setMessageHasMore(page.length === 50);
      setMessagesVerified(true);
    } catch {
      setErrorMessage("Older messages could not be loaded. Your existing message history was left unchanged.");
    } finally {
      setIsLoadingOlderMessages(false);
    }
  }

  // "I have paid" on the plan step (audit P0): one press asks a person to check the payment and switch the plan on. Only runs on the button press.
  const [activationAsk, setActivationAsk] = useState<"idle" | "sending" | "sent" | "failed">("idle");
  async function askForActivation() {
    if (activationAsk === "sending" || activationAsk === "sent") return;
    setActivationAsk("sending");
    setActivationAsk((await sendToTeam(activationRequestMessage())) ? "sent" : "failed");
  }

  // The same button on the first card and on the wizard's last step.
  const activationButton = (
    <span className="client-control-row" data-testid="activation-request"><button className="icon-btn" type="button" disabled={!client || activationAsk === "sending" || activationAsk === "sent"} onClick={() => void askForActivation()}>{activationAsk === "sent" ? "Sent to the team" : activationAsk === "sending" ? "Sending..." : "I have paid: switch my plan on"}</button>{activationAsk === "sent" ? <small role="status">A person will check your payment and reply in your message history below.</small> : activationAsk === "failed" ? <small role="alert">That did not send. Nothing was sent. Please try again.</small> : null}</span>
  );

  const planPayCard = <PlanPayCard onAskForLink={() => sendToTeam(paymentRequestMessage())} paidButton={activationButton} price={Number(client?.monthly_price) || 0} />;

  // Used by the assistant chat: only runs when the client presses "Send this to the Terium team". Returns whether the message was sent.
  async function sendToTeam(text: string): Promise<boolean> {
    if (!supabase || !client) return false;
    try {
      const messageResult = await supabase.rpc("send_client_portal_message", { message_text: text });
      if (messageResult.error) return false;
      void loadClientPortalData({ keepNotice: true, keepForms: true }); // refresh the history in the background; the chat confirms right away and nothing typed is replaced
      return true;
    } catch {
      return false;
    }
  }

  useEffect(() => {
    void loadClientPortalData();
  }, []);

  const supportEmail = appConfig.supportEmail;
  const clientDecisionStatus = (client?.status || "").toLowerCase();
  const setupWasReopenedForMoreInfo = clientDecisionStatus === "intake_sent" && Boolean(client?.notes?.includes("NXQ WEB WEBSITE SETUP REPORT"));
  const latestMoreInfoRequest = getLatestMoreInfoRequest(client?.notes);
  const targetedMoreInfoRequest = getLatestTargetedMoreInfoRequest(client?.notes);
  const targetedMoreInfoField = targetedMoreInfoRequest ? getTargetedFieldControl(targetedMoreInfoRequest) : null;
  // The team asked one question about a setup that was already sent in. The setup counts as complete, so without this the question had no place to be answered.
  const answeringMoreInfo = clientDecisionStatus === "needs_owner_review" && Boolean(targetedMoreInfoRequest);
  const projectDecisionStatus = (rawProjectStage || "").toLowerCase();
  // Only what needs the client, or what stopped the project. "We are checking it" and "we are building it" are said once, by the card on top.
  const portalDecisionNotice = (() => {
    if (clientDecisionStatus === "intake_sent" && setupWasReopenedForMoreInfo) return { tone: "warning", title: "More information needed", body: latestMoreInfoRequest ? `We requested: ${latestMoreInfoRequest}` : "We opened your setup again so you can add what is missing. Go through it below, add the missing details, and send it again." };
    if (answeringMoreInfo) return { tone: "warning", title: "One more detail needed", body: "We have your website setup and need one more answer before we can go on. Answer it in the box below and send it." };
    if (projectDecisionStatus === "frozen") return { tone: "danger", title: "Website service paused", body: `This project is currently paused. Ask below or write to ${supportEmail} for help.` };
    if (projectDecisionStatus === "cancelled") return { tone: "danger", title: "Project cancelled", body: `This website project is marked cancelled. Write to ${supportEmail} if that is not right.` };
    return null;
  })();
  const showTargetedQuestion = (!setupComplete || answeringMoreInfo) && Boolean(targetedMoreInfoRequest) && Boolean(targetedMoreInfoField);
  const setupIsOpen = !setupComplete && !showTargetedQuestion && requestOpen && !flow.setupHref;
  const requestCardShown = homeReady && !setupComplete && !storeSetupSent && !showTargetedQuestion;
  const siteIsLive = projectStage === "care";
  const hasWebsite = flow.family !== "commerce" || siteIsLive; // a store of its own has no website to change or redesign
  const websiteAccepted = hasWebsite && ["approved", "active", "overdue"].includes(clientDecisionStatus);

  return (
    <main className="nxq-page">
      <section className="portal-shell client-home" data-canonical-journey-stage={projectStage} data-setup-open={setupIsOpen || undefined}>
        {lifecycle ? <div className="notice-card warning" role="status" data-testid="lifecycle-notice"><strong>{lifecycle === "cancelled" ? "Your plan is cancelled." : "Your site is paused."}</strong><p>{lifecycle === "cancelled" ? "Your site no longer takes new orders, requests or inquiries. Use the assistant below to send a question to the team if this is a mistake." : "Your site stays visible, but it is not taking new orders, requests, inquiries or booking requests right now. Use the assistant below to send a question to the team when you want it switched back on."}</p></div> : null}
        <div className="portal-header">
          <div>
            <p className="eyebrow">{client && setupComplete && hasWebsite && projectStage !== "setup" ? projectStageLabel : "Your portal"}</p>
            <h1>{client?.business_name || "Welcome"}</h1>
          </div>
          <button className="icon-btn" onClick={() => void signOutToLogin()} type="button"><LogOut size={16} /> Log out</button>
        </div>

        {errorMessage ? <div className="notice-card error">{errorMessage}</div> : null}
        {notice ? <div className="notice-card success" role="status">{notice}</div> : null}
        {portalDecisionNotice ? <div className={`notice-card portal-decision-notice ${portalDecisionNotice.tone}`}><strong>{portalDecisionNotice.title}</strong><p>{portalDecisionNotice.body}</p></div> : null}
        {client && !setupIsOpen ? <MissingBuildAnswers key={client.id} /> : null}
        {client && !setupIsOpen ? <PortalNeedsYou /> : null}

        <div className="client-grid">
          {homeReady && !setupIsOpen ? <SitePreviewCard /> : null}
          {showTargetedQuestion && targetedMoreInfoRequest && targetedMoreInfoField ? (
            <section className="panel panel-wide">
              <div className="panel-title"><Send size={20} /><h2>{targetedMoreInfoField.label}</h2></div>
              <p className="subtle">{targetedMoreInfoRequest.requestedInfo}</p>
              <label className="auth-label" htmlFor="targeted-more-info-answer">{targetedMoreInfoField.label}</label>
              <textarea id="targeted-more-info-answer" maxLength={5000} onChange={(event) => targetedMoreInfoField.onChange(event.target.value)} placeholder={targetedMoreInfoField.placeholder} value={targetedMoreInfoField.value} />
              <button className="wide-btn" disabled={isSubmittingSetup || !client} onClick={() => void submitTargetedMoreInfoUpdate(targetedMoreInfoRequest)} type="button">{isSubmittingSetup ? "Submitting update..." : "Submit requested update"}</button>
            </section>
          ) : requestCardShown && (!requestOpen || flow.setupHref) ? (
            <section className="panel panel-wide request-website-card" data-testid="request-website-card" id="website-setup-sheet">
              <p className="eyebrow">Your next step</p>
              <h2>{hasDraft && !flow.setupHref ? "Finish your setup form" : flow.title}</h2>
              <p className="home-next-detail">{hasDraft && !flow.setupHref ? `You are on step ${setupStep} of 5. Everything you typed is saved.` : flow.requestStep}</p>
              {flow.setupHref
                ? <a className="wide-btn" data-testid="request-website-button" href={flow.setupHref}>{flow.buttonLabel}</a>
                : <button className="wide-btn" data-testid="request-website-button" onClick={openSetup} type="button">{hasDraft ? "Continue my form" : flow.buttonLabel}</button>}
              <ol aria-label="How it goes" className={planActive ? "request-steps short" : "request-steps"}>
                <li className="done"><strong>1. Account</strong><span>Done.</span></li>
                <li className={planActive ? "done" : ""}><strong>2. Plan</strong><span>{planActive ? "Active." : "You can fill in the form first and pay when you like what you see."}</span>{!planActive ? planPayCard : null}</li>
                <li><strong>3. Tell us about your business</strong><span>Then we check it, build it and put it online.</span></li>
              </ol>
            </section>
          ) : requestCardShown ? (
            <section className="panel panel-wide setup-wizard" id="website-setup-sheet" data-testid="setup-wizard" onPointerDown={() => { draftDirty.current = true; }} onKeyDown={() => { draftDirty.current = true; }} onInput={() => { draftDirty.current = true; typedSinceLoad.current = true; }}>
              <div className="setup-wizard-head"><h2>{flow.title}</h2><button className="icon-btn" data-testid="setup-close" onClick={closeSetup} type="button"><X aria-hidden size={16} /> Save and close</button></div>
              <p className="subtle">Five short steps, about 10 minutes, saved as you type. {showSitePreview ? "Watch your website take shape as you answer, before you pay anything." : "Your team builds from these answers."}</p>
              <SetupWizardProgress missing={missingSetupAnswers} onStep={goToStep} step={setupStep} visited={furthestStep} />
              <div className={showSitePreview ? "setup-wizard-body has-preview" : "setup-wizard-body"}>
                <div className="setup-wizard-form">
                  <div className="setup-wizard-panel" data-testid="setup-panel-1" hidden={setupStep !== 1}>
                    <p className="subtle" data-testid="setup-sheet-quickstart">Only the fields marked (required) are needed. Skip what you do not know and add it later.</p>
                    {hasSignupAnswers(signupAnswers) ? (
                      <details className="signup-answers-summary" data-testid="signup-answers-summary">
                        <summary>What you told us at signup (we use this, you do not need to type it again)</summary>
                        <ul>
                          {signupAnswerLines(signupAnswers).map((line) => <li key={line}>{line}</li>)}
                        </ul>
                      </details>
                    ) : null}
                    <label className="auth-label" htmlFor="industry">What kind of business is it? <em className="required-mark">(required)</em></label><input className="auth-input" id="industry" maxLength={120} onChange={(event) => setIndustry(event.target.value)} placeholder="Example: Plumbing, dental office, restaurant group, retail, security company" value={industry} />
                    <label className="auth-label" htmlFor="services">What do you sell or do? <em className="required-mark">(required)</em></label><textarea id="services" maxLength={2000} onChange={(event) => setServices(event.target.value)} placeholder="Example: Drain cleaning, water heaters, bathroom remodels. A comma or a new line starts the next one." value={services} /><ServicesRead value={services} />
                    {showSitePreview && planHasServicePages(previewTier) ? <OptionalSection defaultOpen={Boolean(serviceDetailsReport)} hint="Your plan includes a page of its own for every service you describe here." title="More about each service"><ServiceDetailsFields onChange={setServiceDetailsText} services={siteServices} value={serviceDetailsText} /></OptionalSection> : null}
                    <label className="auth-label" htmlFor="brand-notes">Why do customers pick you? <em className="required-mark">(required)</em></label><textarea id="brand-notes" maxLength={2000} onChange={(event) => setBrandNotes(event.target.value)} placeholder="Example: Family owned since 1998, same-day visits, and we clean up after every job." value={brandNotes} />
                    <label className="auth-label" htmlFor="locations">Where do you work? <em className="required-mark">(required, unless you are national or online)</em></label><textarea id="locations" maxLength={2000} onChange={(event) => setLocations(event.target.value)} placeholder="Example: Sacramento CA, Roseville CA, Folsom CA. List every location if you have more than one." value={locations} />
                    {showSitePreview && planHasTownPages(previewTier) ? <OptionalSection defaultOpen={Boolean(townDetailsReport)} hint="Your plan includes a page of its own for each town you describe here." title="Towns you serve"><TownDetailsFields onChange={setTownDetailsText} served={locations} value={townDetailsText} /></OptionalSection> : null}
                    <div className="setup-form-grid">
                      <label><span>Company size</span><select className="auth-input" onChange={(event) => setCompanyScale(event.target.value)} value={companyScale}><option>Local business</option><option>Regional company</option><option>National company</option><option>Enterprise / large organization</option></select></label>
                      <label><span>How you work</span><select className="auth-input" onChange={(event) => setLocationType(event.target.value)} value={locationType}><option>Single location</option><option>Multiple locations</option><option>Service areas / no storefront</option><option>National / online</option></select></label>
                    </div>
                  </div>
                  <div className="setup-wizard-panel" data-testid="setup-panel-2" hidden={setupStep !== 2}>
                    <label className="auth-label" htmlFor="business-phone">Business phone <em className="required-mark">(required)</em></label><input className="auth-input" id="business-phone" maxLength={40} onChange={(event) => setBusinessPhone(event.target.value)} placeholder="Example: (555) 123-4567" value={businessPhone} />
                    <label className="auth-label" htmlFor="business-email">Business email</label><input className="auth-input" id="business-email" maxLength={200} onChange={(event) => setBusinessEmail(event.target.value)} placeholder="Example: contact@business.com" value={businessEmail} />
                    <label className="auth-label" htmlFor="business-address">Business address</label><input className="auth-input" id="business-address" maxLength={300} onChange={(event) => setBusinessAddress(event.target.value)} placeholder="Example: 123 Main St, Sacramento CA" value={businessAddress} />
                    <label className="auth-label" htmlFor="business-hours">Business hours</label><textarea id="business-hours" maxLength={2000} onChange={(event) => setBusinessHours(event.target.value)} placeholder="Example: Mon-Fri 8am-5pm, Saturday by appointment, Sunday closed." value={businessHours} />
                    <label className="auth-label" htmlFor="emergency-availability">Emergencies or after hours</label><textarea id="emergency-availability" maxLength={2000} onChange={(event) => setEmergencyAvailability(event.target.value)} placeholder="Example: Emergency calls any time, or no emergency service." value={emergencyAvailability} />
                  </div>
                  <div className="setup-wizard-panel" data-testid="setup-panel-3" hidden={setupStep !== 3}>
                    <label className="auth-label" htmlFor="style-direction">Your style in a few words <em className="required-mark">(required)</em></label><AnswerChips label="Style words" onChange={tapAnswer(setStyleDirection)} value={styleDirection} words={STYLE_WORDS} /><textarea id="style-direction" maxLength={2000} onChange={(event) => setStyleDirection(event.target.value)} placeholder="Example: premium, modern, dark, luxury, clean, bold, trustworthy, local, corporate, high-end." value={styleDirection} />
                    <fieldset className="website-look" data-testid="website-look">
                      <legend>Your website's look</legend>
                      <p className="subtle">This is about your website, not this portal.</p>
                      <div className="website-look-modes" role="radiogroup" aria-label="Website colour mode">
                        {colourModeOptions.map((option) => (
                          <label className={colourMode === option.value ? "look-mode active" : "look-mode"} key={option.value}>
                            <input checked={colourMode === option.value} name="website-colour-mode" onChange={() => setColourMode(option.value)} type="radio" value={option.value} />
                            <span><strong>{option.label}</strong><small>{option.hint}</small></span>
                          </label>
                        ))}
                      </div>
                      <div className="website-look-modes" role="radiogroup" aria-label="Website colour theme" data-testid="colour-theme">
                        <p className="subtle">Pick a color theme, or let us choose. You can describe your own colors below.</p>
                        {colourThemeOptions.map((option) => (
                          <label className={colourTheme === option.value ? "look-mode active" : "look-mode"} key={option.value}>
                            <input checked={colourTheme === option.value} name="website-colour-theme" onChange={() => setColourTheme(option.value)} type="radio" value={option.value} />
                            <span><strong>{option.label}</strong><small>{option.swatches.length ? <span aria-hidden="true">{option.swatches.map((hex) => <i key={hex} style={{ display: "inline-block", width: 18, height: 18, borderRadius: 4, marginRight: 4, background: hex, border: "1px solid rgba(128,128,128,.5)", verticalAlign: "middle" }} />)}</span> : "We choose what suits your business."}</small></span>
                          </label>
                        ))}
                      </div>
                      <label className="auth-label" htmlFor="own-colours">Your own colors (optional)</label><input className="auth-input" id="own-colours" maxLength={COLOUR_NOTES_MAX} onChange={(event) => setColourNotes(event.target.value)} placeholder="Example: navy and rose pink, like my logo" value={colourNotes} />
                      <SiteStylePicker onChange={setSiteStyle} value={siteStyle} />
                      <DesignMixer onChange={setDesign} value={design} />
                      <FoldOut chosen={logoSpot === "mix" ? 0 : 1} title="Where your logo goes">
                        <LogoSpotPicker onChange={setLogoSpot} value={logoSpot} />
                      </FoldOut>
                      <FoldOut chosen={(background === "recommend" ? 0 : 1) + (scrollEffects === "off" ? 0 : 1)} title="Page background and scrolling">
                        <div className="website-look-modes" role="radiogroup" aria-label="Website background" data-testid="background-style">
                          <p className="subtle">What should the website background feel like?</p>
                          {backgroundOptions.map((option) => (
                            <label className={background === option.value ? "look-mode active" : "look-mode"} key={option.value}>
                              <input checked={background === option.value} name="website-background" onChange={() => setBackground(option.value)} type="radio" value={option.value} />
                              <span><strong>{option.label}</strong><small>{option.hint}</small></span>
                            </label>
                          ))}
                        </div>
                        <ScrollEffectsPicker onChange={setScrollEffects} value={scrollEffects} />
                        <label className="look-check"><input checked={smoothScroll} onChange={(event) => setSmoothScroll(event.target.checked)} type="checkbox" /><span><strong>Smooth scrolling</strong><small>Pages glide instead of jumping when someone taps a menu link.</small></span></label>
                        <p className="site-options-note" id="site-options-note">The style and scroll choices apply to sites built on our newer multi-page template. A site built before that template may not show them yet.</p>
                      </FoldOut>
                      <label className="look-check"><input checked={seoPreference} onChange={(event) => setSeoPreference(event.target.checked)} type="checkbox" /><span><strong>Let Google and other search engines show my website</strong><small>Recommended. Turn it off only if you do not want to be found in search results.</small></span></label>
                    </fieldset>
                  </div>
                  <div className="setup-wizard-panel" data-testid="setup-panel-4" hidden={setupStep !== 4}>
                    <label className="auth-label" htmlFor="pages-needed">Pages or sections needed <em className="required-mark">(required)</em></label>{standardPackage && showSitePreview ? <p className="subtle" data-testid="plan-pages">{planPagesSentence(packageOptions[selectedPackage].label, planPageLabels)}</p> : null}<AnswerChips label="Pages" onChange={tapAnswer(setPagesNeeded)} value={pagesNeeded} words={PAGE_WORDS} /><textarea id="pages-needed" maxLength={2000} onChange={(event) => setPagesNeeded(event.target.value)} placeholder="Example: Home, About, Services, Locations, Gallery, Reviews, Contact, Quote Request, Careers, FAQ." value={pagesNeeded} />
                    {siteBrandGateway && supabase && client ? <ClientSiteBrand gateway={siteBrandGateway} onLook={setPreviewBrand} previewUrl={brandPreviewUrl} upload={createPhotoUploader(supabase, client.id)} /> : null}
                    {sitePhotosGateway && supabase && client ? <ClientSitePhotos gateway={sitePhotosGateway} upload={createPhotoUploader(supabase, client.id)} /> : null}
                    <OptionalSection defaultOpen={Boolean(reviewsText.trim() || creatorLinksText.trim() || competitors.trim())} hint="Real reviews from your customers, your social pages, and websites you like the look of." title="Reviews, links and examples">
                      <label className="auth-label" htmlFor="customer-reviews">Customer reviews for the site</label><textarea id="customer-reviews" maxLength={2400} onChange={(event) => setReviewsText(event.target.value)} placeholder={"One review per line, then a dash and who said it. Example:\nFast, tidy and fair price - Sam, Dallas\nOnly real reviews from your own customers, please."} value={reviewsText} />
                      <label className="auth-label" htmlFor="creator-links">Links for the site: videos, shop, booking, social</label><textarea id="creator-links" maxLength={2000} onChange={(event) => setCreatorLinksText(event.target.value)} placeholder={"One link per line: a name, a dash, then the address. Example:\nMy YouTube channel - https://youtube.com/@me\nBook a call - https://calendly.com/me\nMerch store - https://me.myshopify.com"} value={creatorLinksText} />
                      <label className="auth-label" htmlFor="competitors">Websites you like, or your competitors</label><textarea id="competitors" maxLength={2000} onChange={(event) => setCompetitors(event.target.value)} placeholder="Paste the addresses, one per line." value={competitors} />
                    </OptionalSection>
                    <OptionalSection defaultOpen={leadAndAssistantHaveContent} title="Rules for new customers and the website assistant" hint="What counts as urgent, and what the assistant may say. You can add these later.">
                    <div className="setup-section-divider"><span>New customers</span><p>Tell us how your website should handle real customers, quote requests, and urgent leads.</p></div>
                    <label className="auth-label" htmlFor="preferred-contact-method">Preferred contact method</label><textarea id="preferred-contact-method" maxLength={2000} onChange={(event) => setPreferredContactMethod(event.target.value)} placeholder="Example: Call first, text for quick questions, email for estimates, send all quote requests through the website form." value={preferredContactMethod} />
                    <label className="auth-label" htmlFor="urgent-lead-rules">What counts as urgent?</label><textarea id="urgent-lead-rules" maxLength={2000} onChange={(event) => setUrgentLeadRules(event.target.value)} placeholder="Example: Emergencies, same-day bookings, large commercial jobs, safety issues, high-budget requests." value={urgentLeadRules} />
                    <label className="auth-label" htmlFor="rejected-jobs">Jobs or customers to reject</label><textarea id="rejected-jobs" maxLength={2000} onChange={(event) => setRejectedJobs(event.target.value)} placeholder="Example: We do not take tiny jobs under $300, no out-of-state work, no unsafe requests, no free estimates outside service area." value={rejectedJobs} />
                    <label className="auth-label" htmlFor="areas-not-served">Areas not served</label><textarea id="areas-not-served" maxLength={2000} onChange={(event) => setAreasNotServed(event.target.value)} placeholder="Example: We do not serve out-of-state jobs or locations more than 50 miles away." value={areasNotServed} />

                    <div className="setup-section-divider"><span>Website assistant rules</span><p>These rules help your website team prepare the future website assistant so it knows what it can say safely.</p></div>
                    <label className="auth-label" htmlFor="ai-can-answer">What can the website assistant answer?</label><textarea id="ai-can-answer" maxLength={2000} onChange={(event) => setAiCanAnswer(event.target.value)} placeholder="Example: Services, hours, service areas, booking steps, basic pricing ranges, warranty info, financing steps, common FAQs." value={aiCanAnswer} />
                    <label className="auth-label" htmlFor="ai-never-promise">What should it never promise?</label><textarea id="ai-never-promise" maxLength={2000} onChange={(event) => setAiNeverPromise(event.target.value)} placeholder="Example: Never promise exact prices, same-day availability, legal/medical/financial advice, guaranteed approval, or final quotes without owner review." value={aiNeverPromise} />
                    <label className="auth-label" htmlFor="escalation-rules">When should it escalate to support or the owner?</label><textarea id="escalation-rules" maxLength={2000} onChange={(event) => setEscalationRules(event.target.value)} placeholder="Example: Escalate angry customers, refund questions, large contracts, urgent safety issues, custom quotes, unclear requests, or anything outside normal services." value={escalationRules} />

                    </OptionalSection>
                  </div>
                  <div className="setup-wizard-panel" data-testid="setup-panel-5" hidden={setupStep !== 5}>
                    <SetupMissingList missing={missingSetupAnswers} onOpen={openAnswer} />
                    {/* Audit P0 (2026-12-21): the setup form no longer offers a plan picker. Tapping a plan card here used to change the client's plan and monthly price
                        on submit, outside the reviewed plan-change flow. The form now shows the client's current plan, read-only, and points to Settings to change it. */}
                    {standardPackage ? (
                      <div className="notice-card" data-testid="setup-current-plan">
                        <strong>Your plan: {packageOptions[selectedPackage].label} (${packageOptions[selectedPackage].price}/mo)</strong>
                        <p className="subtle">This form only collects details for your website. It never changes your plan or price. Want a different plan? Ask for it in <a href="/client/settings#plan">Settings</a> and the team will review it.</p>
                      </div>
                    ) : null}
                    {!planActive ? (
                      <div className="notice-card warning" data-testid="plan-not-active-notice">
                        <strong>Like what you see? Your plan switches the build on.</strong>
                        <p>Your answers and your preview are saved, so there is no rush. The send button unlocks once your plan is active. Already paid? Press the button and a person will switch it on.</p>
                        {planPayCard}
                      </div>
                    ) : null}
                    <div className="agreement-box">
                      <label><input checked={agreementAccepted} onChange={(event) => setAgreementAccepted(event.target.checked)} type="checkbox" /><span><em className="required-mark">(required)</em> I acknowledge and agree that my website team will use the information I submit to prepare a brand-new website project. I understand that agreement acceptance and billing activation are required before final website access/live service.</span></label>
                      <label className="auth-label" htmlFor="typed-signature">Typed signature <em className="required-mark">(required)</em></label><input className="auth-input" id="typed-signature" maxLength={120} onChange={(event) => setTypedSignature(event.target.value)} placeholder="Type your full name" value={typedSignature} />
                    </div>
                    {!planActive ? <p className="subtle" data-testid="submit-locked-note">Sending unlocks once your plan is active. Your answers are saved to your account in the meantime, so you can finish on any device.</p> : null}
                    {setupTried && errorMessage ? <div className="notice-card error" role="alert" ref={setupErrorRef} data-testid="setup-submit-error">{errorMessage}</div> : null}
                    <button className="wide-btn" disabled={isSubmittingSetup || !client || !planActive} onClick={() => void submitWebsiteSetup()} type="button">{isSubmittingSetup ? "Submitting setup..." : planActive ? "Request my website" : "Request my website (unlocks when your plan is active)"}</button>
                  </div>
                  <SetupWizardNav onStep={goToStep} step={setupStep} />
                  <p className="subtle" data-testid="setup-save-status" role="status">{serverSave.state === "saved" && serverSave.at ? `Saved to your account at ${new Date(serverSave.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}. Open the portal on any device to keep going.` : serverSave.state === "failed" ? "Saved on this device only for now (your account could not be reached). We will try again as you type." : "Your answers are saved as you type."}</p>
                </div>
                {showSitePreview ? (
                  <aside className={previewOpen ? "setup-wizard-preview is-open" : "setup-wizard-preview"}>
                    <button aria-expanded={previewOpen} className="wide-btn setup-wizard-preview-toggle" data-testid="preview-toggle" onClick={() => setPreviewOpen((open) => !open)} type="button">{previewOpen ? "Hide my preview" : "See my website so far"}</button>
                    <div className="setup-wizard-preview-body">
                      <Suspense fallback={<p className="subtle" role="status">Getting your preview ready...</p>}>
                        <SitePreview
                          answers={{ businessName: client?.business_name ?? "", tierKey: previewTier, industry, services, locations, phone: businessPhone, email: businessEmail, brandNotes, styleDirection, reviewsText, creatorLinksText, colourMode, colourTheme, background, logoSpot, siteStyle, design }}
                          brand={previewBrand}
                          colourNotes={colourNotes}
                        />
                      </Suspense>
                    </div>
                  </aside>
                ) : null}
              </div>
            </section>
          ) : !homeReady ? (
            isLoading ? <p className="empty-state panel-wide" role="status">Opening your portal...</p> : null
          ) : (
            websiteAccepted ? (
              <section aria-label="What do you want to do?" className="panel panel-wide" data-testid="home-actions">
                <h2>What do you want to do?</h2>
                <div className="home-actions">
                  <a className="icon-btn" href="/client/business/changes"><Pencil aria-hidden size={17} /> Change my site</a>
                  <a className="icon-btn" href="/client/files"><UploadCloud aria-hidden size={17} /> Send photos or files</a>
                  <a className="icon-btn" href="/client/domain"><Globe aria-hidden size={17} /> My domain</a>
                  <a className="icon-btn" data-testid="redesign-link" href="/client/business/changes?mode=redesign"><Paintbrush aria-hidden size={17} /> Redesign my website</a>
                </div>
              </section>
            ) : null
          )}

          {homeReady && !setupIsOpen && clientDecisionStatus !== "denied" ? (
            <>
              {flow.family === "commerce" && requestCardShown ? null : <ClientCommercePortalTab />}
              {hasBooking ? (
                <section aria-label="Your booking page" className="panel panel-wide" data-testid="home-booking-card">
                  <div className="panel-title"><CalendarClock aria-hidden size={20} /><div><h2>Your booking page</h2><p className="subtle">Your services, your hours, and who asked for an appointment.</p></div></div>
                  <div className="home-actions">
                    <a className="icon-btn" href="/client/booking"><CalendarClock aria-hidden size={17} /> Requests and setup</a>
                    <a className="icon-btn" href="/client/today"><ListChecks aria-hidden size={17} /> Today</a>
                  </div>
                </section>
              ) : null}
              {siteIsLive ? <ClientVisitsGraph /> : null}
              {siteIsLive ? <ClientWebsiteSecurity /> : null}
            </>
          ) : null}

          <AssistantChat canSend={Boolean(client)} suggestions={suggestedQuestions({ website: hasWebsite, store: hasStore, live: siteIsLive })} sendToTeam={sendToTeam} />

          {messages.length > 0 || !messagesVerified ? (
            <section className="panel panel-wide">
              <div className="panel-title panel-title-row"><div className="panel-title"><MessageCircle size={20} /><h2>Message history</h2></div><button className="icon-btn" disabled={isLoading || isSubmittingSetup} onClick={() => void loadClientPortalData({ keepForms: true })} type="button"><RefreshCcw size={16} /> Refresh</button></div>
              <div className="message-list" role="region" aria-label="Messages" tabIndex={0}>
                {!messagesVerified ? <div className="empty-state">{isLoading ? "Loading your messages..." : "Message history could not be verified right now."}</div> : null}
                {messagesVerified && messageHasMore ? <button className="wide-btn" type="button" onClick={() => void loadOlderMessages()} disabled={isLoadingOlderMessages}>{isLoadingOlderMessages ? "Loading…" : "Load older messages"}</button> : null}
                {messagesVerified ? messages.map((message) => {
                  const senderLabel = message.sender_type === "client" ? "You" : "Support";
                  const statusLabel = message.sender_type === "client" ? "Sent" : "Received";
                  return <article className="message-card" key={message.id}><div className="message-card-top"><strong>{senderLabel}</strong><span>{new Date(message.created_at).toLocaleString([], { dateStyle: "short", timeStyle: "short" })}</span></div><p>{message.message.replace(/^\[[^\]\n]{3,40}\]\s*/, "")}</p><small>{statusLabel}</small></article>;
                }) : null}
              </div>
            </section>
          ) : null}

          {notifications.length > 0 && !setupIsOpen ? (
            <section className="panel panel-wide">
              <div className="panel-title panel-title-row"><div className="panel-title"><Bell size={20} /><h2>Latest news</h2></div><a className="home-quiet-link" href="/client/notifications">See all</a></div>
              <div className="owner-message-list">
                {notifications.map((notification) => (
                  <article className="owner-message-card" key={notification.id}>
                    <strong>{notification.subject || "Notification"}</strong>
                    <p>{notification.body}</p>
                    <small>{new Date(notification.created_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</small>
                  </article>
                ))}
              </div>
            </section>
          ) : null}

          {!setupIsOpen ? <PortalFindBar /> : null}
        </div>
      </section>
    </main>
  );
}
