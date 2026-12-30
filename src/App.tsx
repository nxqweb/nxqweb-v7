import { Suspense, useCallback, useState, type ReactNode } from "react";
import { AppErrorBoundary } from "./components/AppErrorBoundary";
import { glassKind } from "./lib/theme";
import { PremiumBackdrop } from "./components/PremiumBackdrop";
import { normalizePath } from "./lib/pageMeta";
import { named } from "./lib/namedPage";
import { keepPlace } from "./lib/keepPlace";
import { innerPath, sitePlace } from "./lib/sitePlace";
import { staffMark } from "./lib/staffConfig";
import { websiteCheckOn } from "./lib/websiteCheckConfig";
import { isLinkPath, webLinkOn } from "./lib/webLinkConfig";

// The parts around the portal and owner pages come in their own files: the public site needs none of them.
const portalParts = () => import("./components/portalParts");
const ownerParts = () => import("./components/ownerParts");
const PortalBar = named(portalParts, "PortalBar");
const ReportProblem = named(portalParts, "ReportProblem");
const ReferralClaimer = named(portalParts, "ReferralClaimer");
const GuideMe = named(portalParts, "GuideMe");
const QuickLinksFooter = named(portalParts, "QuickLinksFooter");
const ClientPortalTopCards = named(portalParts, "ClientPortalTopCards");
const ClientPortalTutorialOverlay = named(portalParts, "ClientPortalTutorialOverlay");
const OwnerOnClientPage = named(portalParts, "OwnerOnClientPage");
const OwnerProtectedRoute = named(ownerParts, "OwnerProtectedRoute");
const OwnerCommandCenter = named(ownerParts, "OwnerCommandCenter");

const CheckEmail = named(() => import("./pages/CheckEmail"), "CheckEmail");
const ForgotPassword = named(() => import("./pages/ForgotPassword"), "ForgotPassword");
const ClientAccount = named(() => import("./pages/ClientAccount"), "ClientAccount");
const ClientBillingStatus = named(() => import("./pages/ClientBillingStatus"), "ClientBillingStatus");
const ClientBusinessAnalytics = named(() => import("./pages/ClientBusinessAnalytics"), "ClientBusinessAnalytics");
const ClientBusinessFunnel = named(() => import("./pages/ClientBusinessFunnel"), "ClientBusinessFunnel");
const ClientBusinessChanges = named(() => import("./pages/ClientBusinessChanges"), "ClientBusinessChanges");
const ClientBusinessDashboard = named(() => import("./pages/ClientBusinessDashboard"), "ClientBusinessDashboard");
const ClientBusinessLeads = named(() => import("./pages/ClientBusinessLeads"), "ClientBusinessLeads");
const ClientBusinessLocations = named(() => import("./pages/ClientBusinessLocations"), "ClientBusinessLocations");
const ClientBusinessReports = named(() => import("./pages/ClientBusinessReports"), "ClientBusinessReports");
const ClientBusinessSeo = named(() => import("./pages/ClientBusinessSeo"), "ClientBusinessSeo");
const ClientCommerceCatalog = named(() => import("./pages/ClientCommerceCatalog"), "ClientCommerceCatalog");
const ClientCommerceCategories = named(() => import("./pages/ClientCommerceCategories"), "ClientCommerceCategories");
const ClientCommerceDashboard = named(() => import("./pages/ClientCommerceDashboard"), "ClientCommerceDashboard");
const ClientCommerceInventory = named(() => import("./pages/ClientCommerceInventory"), "ClientCommerceInventory");
const ClientPlacesRoute = named(() => import("./pages/ClientPlacesRoute"), "ClientPlacesRoute");
const ClientCommerceLiveStore = named(() => import("./pages/ClientCommerceLiveStore"), "ClientCommerceLiveStore");
const ClientCommerceOrders = named(() => import("./pages/ClientCommerceOrders"), "ClientCommerceOrders");
const ClientCommercePreview = named(() => import("./pages/ClientCommercePreview"), "ClientCommercePreview");
const ClientCommerceProductImages = named(() => import("./pages/ClientCommerceProductImages"), "ClientCommerceProductImages");
const ClientCommerceImport = named(() => import("./pages/ClientCommerceImport"), "ClientCommerceImport");
const ClientCommerceProducts = named(() => import("./pages/ClientCommerceProducts"), "ClientCommerceProducts");
const ClientCommerceReadiness = named(() => import("./pages/ClientCommerceReadiness"), "ClientCommerceReadiness");
const ClientCommerceRequests = named(() => import("./pages/ClientCommerceRequests"), "ClientCommerceRequests");
const ClientCommerceSetup = named(() => import("./pages/ClientCommerceSetup"), "ClientCommerceSetup");
const ClientCommerceTutorial = named(() => import("./pages/ClientCommerceTutorial"), "ClientCommerceTutorial");
const ClientCommerceUsage = named(() => import("./pages/ClientCommerceUsage"), "ClientCommerceUsage");
const ClientCommerceWebsiteContent = named(() => import("./pages/ClientCommerceWebsiteContent"), "ClientCommerceWebsiteContent");
const ClientDomainStatus = named(() => import("./pages/ClientDomainStatus"), "ClientDomainStatus");
const ClientLaunchJourneyPage = named(() => import("./pages/ClientLaunchJourney"), "ClientLaunchJourneyPage");
const ClientFiles = named(() => import("./pages/ClientFiles"), "ClientFiles");
const ClientNotificationPreferences = named(() => import("./pages/ClientNotificationPreferences"), "ClientNotificationPreferences");
const ClientShield = named(() => import("./pages/ClientShield"), "ClientShield");
const ClientPortal = named(() => import("./pages/ClientPortal"), "ClientPortal");
const PublicInfoPage = named(() => import("./pages/PublicInfoPage"), "PublicInfoPage");
const ClientHelp = named(() => import("./pages/ClientHelp"), "ClientHelp");
const ClientRewards = named(() => import("./pages/ClientRewards"), "ClientRewards");
const ClientReviewsRoute = named(() => import("./pages/ClientReviewsRoute"), "ClientReviewsRoute");
const ClientGoogleRoute = named(() => import("./pages/ClientGoogleRoute"), "ClientGoogleRoute");
const ClientWebsiteDesignerRoute = named(() => import("./pages/ClientWebsiteDesignerRoute"), "ClientWebsiteDesignerRoute");
const ClientAssistantRoute = named(() => import("./pages/ClientAssistantRoute"), "ClientAssistantRoute");
const ClientReceptionistRoute = named(() => import("./pages/ClientReceptionistRoute"), "ClientReceptionistRoute");
const ClientSummaryRoute = named(() => import("./pages/ClientSummaryRoute"), "ClientSummaryRoute");
const ClientAttentionRoute = named(() => import("./pages/ClientAttentionRoute"), "ClientAttentionRoute");
const ClientBookingRoute = named(() => import("./pages/ClientBookingRoute"), "ClientBookingRoute");
const ClientBookingTodayRoute = named(() => import("./pages/ClientBookingToday"), "ClientBookingTodayRoute");
const ClientMembershipRoute = named(() => import("./pages/ClientMembershipRoute"), "ClientMembershipRoute");
const PublicBookingRoute = named(() => import("./pages/PublicBookingRoute"), "PublicBookingRoute");
const ClientSecurityPrivacy = named(() => import("./pages/ClientSecurityPrivacy"), "ClientSecurityPrivacy");
const ClientSettings = named(() => import("./pages/ClientSettings"), "ClientSettings");
const ClientWebsiteHealth = named(() => import("./pages/ClientWebsiteHealth"), "ClientWebsiteHealth");
const ClientTeamRoute = named(() => import("./pages/ClientTeamRoute"), "ClientTeamRoute");
const ClientValueHistory = named(() => import("./pages/ClientValueHistory"), "ClientValueHistory");
const OwnerAutomationHealth = named(() => import("./pages/OwnerAutomationHealth"), "OwnerAutomationHealth");
const OwnerBillingLifecycle = named(() => import("./pages/OwnerBillingLifecycle"), "OwnerBillingLifecycle");
const OwnerCommerceBuildQueue = named(() => import("./pages/OwnerCommerceBuildQueue"), "OwnerCommerceBuildQueue");
const OwnerCommerceHub = named(() => import("./pages/OwnerCommerceHub"), "OwnerCommerceHub");
const OwnerCommerceReviews = named(() => import("./pages/OwnerCommerceReviews"), "OwnerCommerceReviews");
const OwnerCommerceUsage = named(() => import("./pages/OwnerCommerceUsage"), "OwnerCommerceUsage");
const OwnerDeployments = named(() => import("./pages/OwnerDeployments"), "OwnerDeployments");
const OwnerExceptionCenter = named(() => import("./pages/OwnerExceptionCenter"), "OwnerExceptionCenter");
const OwnerFiles = named(() => import("./pages/OwnerFiles"), "OwnerFiles");
const OwnerGrowthCenter = named(() => import("./pages/OwnerGrowthCenter"), "OwnerGrowthCenter");
const OwnerLaunchReadiness = named(() => import("./pages/OwnerLaunchReadiness"), "OwnerLaunchReadiness");
const OwnerReadyToOpen = named(() => import("./pages/OwnerReadyToOpen"), "OwnerReadyToOpen");
const OwnerPlanChanges = named(() => import("./pages/OwnerPlanChanges"), "OwnerPlanChanges");
const OwnerStoreLook = named(() => import("./pages/OwnerStoreLook"), "OwnerStoreLook");
const OwnerWebLink = named(() => import("./pages/OwnerWebLink"), "OwnerWebLink");
const OwnerReceptionist = named(() => import("./pages/OwnerReceptionist"), "OwnerReceptionist");
const OwnerBackgrounds = named(() => import("./pages/OwnerBackgrounds"), "OwnerBackgrounds");
const OwnerNetlifyBudget = named(() => import("./pages/OwnerNetlifyBudget"), "OwnerNetlifyBudget");
const OwnerClientLifecycle = named(() => import("./pages/OwnerClientLifecycle"), "OwnerClientLifecycle");
const OwnerClientProducts = named(() => import("./pages/OwnerClientProducts"), "OwnerClientProducts");
const OwnerPortal = named(() => import("./pages/OwnerPortal"), "OwnerPortal");
const OwnerPreviewRequests = named(() => import("./pages/OwnerPreviewRequests"), "OwnerPreviewRequests");
const OwnerProductFamilies = named(() => import("./pages/OwnerProductFamilies"), "OwnerProductFamilies");
const OwnerProductionLaunches = named(() => import("./pages/OwnerProductionLaunches"), "OwnerProductionLaunches");
const OwnerProductionStatus = named(() => import("./pages/OwnerProductionStatus"), "OwnerProductionStatus");
const OwnerProviderHealth = named(() => import("./pages/OwnerProviderHealth"), "OwnerProviderHealth");
const OwnerSecurity = named(() => import("./pages/OwnerSecurity"), "OwnerSecurity");
const TwoStepGate = named(() => import("./components/TwoStepGate"), "TwoStepGate");
const OwnerSalesPipeline = named(() => import("./pages/OwnerSalesPipeline"), "OwnerSalesPipeline");
const OwnerOutreachCard = named(() => import("./pages/OwnerOutreachCard"), "OwnerOutreachCard");
const OwnerStorefrontProvisioning = named(() => import("./pages/OwnerStorefrontProvisioning"), "OwnerStorefrontProvisioning");
const PortalLanding = named(() => import("./pages/PortalLanding"), "PortalLanding");
const PortalLogin = named(() => import("./pages/PortalLogin"), "PortalLogin");
const PortalSignup = named(() => import("./pages/PortalSignup"), "PortalSignup");
const PublicCommerceCheckout = named(() => import("./pages/PublicCommerceCheckout"), "PublicCommerceCheckout");
const PublicCommerceRequest = named(() => import("./pages/PublicCommerceRequest"), "PublicCommerceRequest");
const PublicCommerceStorefront = named(() => import("./pages/PublicCommerceStorefront"), "PublicCommerceStorefront");
const PublicShopperAccount = named(() => import("./pages/PublicShopperAccount"), "PublicShopperAccount");
const PublicHome = named(() => import("./pages/PublicHome"), "PublicHome");
const PublicPlans = named(() => import("./pages/PublicPlans"), "PublicPlans");
const PublicWhy = named(() => import("./pages/PublicWhy"), "PublicWhy");
const PublicWebLink = named(() => import("./pages/PublicWebLink"), "PublicWebLink");
const PublicExamples = named(() => import("./pages/PublicExamples"), "PublicExamples");
const WebsiteCheck = named(() => import("./pages/WebsiteCheck"), "WebsiteCheck");
const WebLink = named(() => import("./pages/WebLink"), "WebLink"); // companies on the same job (lib/webLinkConfig.ts)
const ResetPassword = named(() => import("./pages/ResetPassword"), "ResetPassword");
const WebsiteAround = named(() => import("./components/WebsiteAround"), "WebsiteAround"); // a client's own menu around their store and booking page
const PortalJoin = named(() => import("./pages/PortalJoin"), "PortalJoin");
const StaffPortal = named(() => import("./components/StaffPortal"), "StaffPortal"); // the portal of a staff member (lib/staffConfig.ts)
const NotFound = named(() => import("./pages/NotFound"), "NotFound");

// A staff member's login (lib/staffConfig.ts) opens the same pages through their own frame, which shows only what their role reaches.
const onStaffSide = () => /^\/client(\/|$)/.test(window.location.pathname) && staffMark() !== "";
function AppRoutes() { return onStaffSide() ? <StaffPortal><PageRoutes /></StaffPortal> : <PageRoutes />; }

function PageRoutes() {
  const path = innerPath(normalizePath(window.location.pathname));
  if (path === "/owner/login") { window.location.replace("/portal/login"); return null; }
  if (path === "/owner/product-families") return <OwnerProtectedRoute><OwnerProductFamilies /></OwnerProtectedRoute>;
  if (path === "/owner/billing") return <OwnerProtectedRoute><OwnerBillingLifecycle /></OwnerProtectedRoute>;
  if (path === "/owner/commerce") return <OwnerProtectedRoute><OwnerCommerceHub /></OwnerProtectedRoute>;
  if (path === "/owner/commerce-usage") return <OwnerProtectedRoute><OwnerCommerceUsage /></OwnerProtectedRoute>;
  if (path === "/owner/commerce-builds") return <OwnerProtectedRoute><OwnerCommerceBuildQueue /></OwnerProtectedRoute>;
  if (path === "/owner/commerce-reviews") return <OwnerProtectedRoute><OwnerCommerceReviews /></OwnerProtectedRoute>;
  if (path === "/owner/storefront-provisioning") return <OwnerProtectedRoute><OwnerStorefrontProvisioning /></OwnerProtectedRoute>;
  if (path === "/owner/production-status") return <OwnerProtectedRoute><OwnerProductionStatus /></OwnerProtectedRoute>;
  if (path === "/owner/production-launches") return <OwnerProtectedRoute><OwnerProductionLaunches /></OwnerProtectedRoute>;
  if (path === "/owner/preview-requests") return <OwnerProtectedRoute><OwnerPreviewRequests /></OwnerProtectedRoute>;
  if (path === "/owner/deployments") return <OwnerProtectedRoute><OwnerDeployments /></OwnerProtectedRoute>;
  if (path === "/owner/exceptions") return <OwnerProtectedRoute><OwnerExceptionCenter /></OwnerProtectedRoute>;
  if (path === "/owner/providers") return <OwnerProtectedRoute><OwnerProviderHealth /></OwnerProtectedRoute>;
  if (path === "/owner/automation-health") return <OwnerProtectedRoute><OwnerAutomationHealth /></OwnerProtectedRoute>;
  if (path === "/owner/launch-readiness") return <OwnerProtectedRoute><OwnerLaunchReadiness /></OwnerProtectedRoute>;
  if (path === "/owner/ready-to-open") return <OwnerProtectedRoute><OwnerReadyToOpen /></OwnerProtectedRoute>;
  if (path === "/owner/growth") return <OwnerProtectedRoute><OwnerGrowthCenter /></OwnerProtectedRoute>;
  if (path === "/owner/sales") return <OwnerProtectedRoute><OwnerSalesPipeline /></OwnerProtectedRoute>;
  if (path === "/owner/outreach-card") return <OwnerProtectedRoute><OwnerOutreachCard /></OwnerProtectedRoute>;
  if (path === "/owner/files") return <OwnerProtectedRoute><OwnerFiles /></OwnerProtectedRoute>;
  if (path === "/owner/plan-changes") return <OwnerProtectedRoute><OwnerPlanChanges /></OwnerProtectedRoute>;
  if (path === "/owner/store-look") return <OwnerProtectedRoute><OwnerStoreLook /></OwnerProtectedRoute>;
  if (path === "/owner/receptionist") return <OwnerProtectedRoute><OwnerReceptionist /></OwnerProtectedRoute>;
  if (path === "/owner/web-link") return <OwnerProtectedRoute><OwnerWebLink /></OwnerProtectedRoute>;
  if (path === "/owner/backgrounds") return <OwnerProtectedRoute><OwnerBackgrounds /></OwnerProtectedRoute>;
  if (path === "/owner/netlify-budget") return <OwnerProtectedRoute><OwnerNetlifyBudget /></OwnerProtectedRoute>;
  if (path === "/owner/client-lifecycle") return <OwnerProtectedRoute><OwnerClientLifecycle /></OwnerProtectedRoute>;
  if (path === "/owner/client-products") return <OwnerProtectedRoute><OwnerClientProducts /></OwnerProtectedRoute>;
  if (path === "/owner/security") return <OwnerProtectedRoute><OwnerSecurity /></OwnerProtectedRoute>;
  if (path === "/owner") return <OwnerProtectedRoute><><OwnerCommandCenter /><OwnerPortal /></></OwnerProtectedRoute>;
  if (path.startsWith("/owner/")) { window.location.replace("/owner"); return null; }

  if (path === "/client/account") return <ClientAccount />;
  if (path === "/client/billing") return <ClientBillingStatus />;
  if (path === "/client/team") return <ClientTeamRoute />;
  if (path === "/client/health") return <ClientWebsiteHealth />;
  if (path === "/client/shield") return <ClientShield />;
  if (path === "/client/history") return <ClientValueHistory />;
  if (path === "/client/domain") return <ClientDomainStatus />;
  if (path === "/client/journey") return <ClientLaunchJourneyPage />;
  if (path === "/client/files") return <ClientFiles />;
  if (path === "/client/notifications") return <ClientNotificationPreferences />;
  if (path === "/client/security-privacy") return <ClientSecurityPrivacy />;
  if (path === "/client/help") return <ClientHelp />;
  if (path === "/client/rewards") return <ClientRewards />;
  if (path === "/client/reviews") return <ClientReviewsRoute />;
  if (path === "/client/google") return <ClientGoogleRoute />;
  if (path === "/client/design") return <ClientWebsiteDesignerRoute />;
  if (path === "/client/assistant") return <ClientAssistantRoute />;
  if (path === "/client/receptionist") return <ClientReceptionistRoute />;
  if (path === "/client/summary") return <ClientSummaryRoute />;
  if (path === "/client/attention") return <ClientAttentionRoute />;
  if (path === "/client/booking") return <ClientBookingRoute />;
  if (path === "/client/today") return <ClientBookingTodayRoute />;
  if (path === "/client/members") return <ClientMembershipRoute />;
  if (path === "/client/business/leads") return <ClientBusinessLeads />;
  if (path === "/client/business/changes") return <ClientBusinessChanges />;
  if (path === "/client/business/locations") return <ClientBusinessLocations />;
  if (path === "/client/business/analytics") return <ClientBusinessAnalytics />;
  if (path === "/client/business/funnel") return <ClientBusinessFunnel />;
  if (path === "/client/business/reports") return <ClientBusinessReports />;
  if (path === "/client/business/seo") return <ClientBusinessSeo />;
  if (path === "/client/business") return <ClientBusinessDashboard />;
  if (path === "/client/commerce/readiness") return <ClientCommerceReadiness />;
  if (path === "/client/commerce/tutorial") return <ClientCommerceTutorial />;
  if (path === "/client/commerce/preview") return <ClientCommercePreview />;
  if (path === "/client/commerce/catalog") return <ClientCommerceCatalog />;
  if (path === "/client/commerce/categories") return <ClientCommerceCategories />;
  if (path === "/client/commerce/inventory") return <ClientCommerceInventory />;
  if (path === "/client/commerce/places") return <ClientPlacesRoute />;
  if (path === "/client/commerce/live") return <ClientCommerceLiveStore />;
  if (path === "/client/commerce/orders") return <ClientCommerceOrders />;
  if (path === "/client/commerce/requests") return <ClientCommerceRequests />;
  if (path === "/client/commerce/images") return <ClientCommerceProductImages />;
  if (path === "/client/commerce/content") return <ClientCommerceWebsiteContent />;
  if (path === "/client/commerce/import") return <ClientCommerceImport />;
  if (path === "/client/commerce/products") return <ClientCommerceProducts />;
  if (path === "/client/commerce/usage") return <ClientCommerceUsage />;
  if (path === "/client/commerce/setup") return <ClientCommerceSetup />;
  if (path === "/client/commerce") return <ClientCommerceDashboard />;
  if (path === "/client/settings") return <ClientSettings />;
  if (path === "/client") return <><ClientPortalTopCards /><ClientPortal /><ClientPortalTutorialOverlay /></>;
  if (path.startsWith("/client/")) { window.location.replace("/client"); return null; }

  // Keep reserved Commerce routes ahead of the generic /store/:slug matcher.
  if (path === "/store/checkout") return <PublicCommerceCheckout />;
  if (path === "/store/request") return <PublicCommerceRequest />;
  if (/^\/store\/[^/]+(\/checkout)?\/?$/.test(path)) return <PublicCommerceStorefront />;
  if (/^\/store\/[^/]+\/account\/?$/.test(path)) return <PublicShopperAccount />;
  if (/^\/book\/[^/]+\/?$/.test(path)) return <PublicBookingRoute />;
  if (path === "/plans") return <PublicPlans />;
  if (path === "/examples") return <PublicExamples />;
  if (path === "/why") return <PublicWhy />;
  if (websiteCheckOn && path === "/website-check") return <WebsiteCheck />;
  if (webLinkOn && path === "/web-link") return <PublicWebLink />;
  if (isLinkPath(path)) return <WebLink />;
  if (path === "/about") return <PublicInfoPage slug="about" />;
  if (path === "/contact") return <PublicInfoPage slug="contact" />;
  if (path === "/privacy") return <PublicInfoPage slug="privacy" />;
  if (path === "/terms") return <PublicInfoPage slug="terms" />;
  if (path === "/portal/login") return <PortalLogin />;
  if (path === "/portal/signup") return <PortalSignup />;
  if (path === "/portal/check-email") return <CheckEmail />;
  if (path === "/portal/join") return <PortalJoin />;
  if (path === "/portal/forgot-password") return <ForgotPassword />;
  if (path === "/portal/reset-password") return <ResetPassword />;
  if (path === "/portal") return <PortalLanding />;
  if (path.startsWith("/portal/")) { window.location.replace("/portal"); return null; }
  if (path === "/" || path === "/index.html") return <PublicHome />;
  return <NotFound />;
}

keepPlace();

// Pages for someone who is signed in. Whoever set up two-step login is asked for the code before any of them opens.
const signedInPage = /^\/((client|owner|link)(\/|$)|portal\/reset-password\/?$)/;

// The circuit backdrop stands behind every agency page. Stores and booking pages show the client's own look instead.
function hasBackdrop(path: string): boolean {
  if (path.startsWith("/store")) return false;
  return glassKind(path) !== null;
}

// The parts around the page load on their own. If one cannot be fetched, the page itself still works.
function Around({ children }: { children: ReactNode }) {
  return <AppErrorBoundary quiet><Suspense fallback={null}>{children}</Suspense></AppErrorBoundary>;
}

function App() {
  const [ownerHere, setOwnerHere] = useState(false); // the owner's login on a client page: one clear note stands in for the page (not on Settings: email and password there are the owner's own)
  const foundOwner = useCallback(() => setOwnerHere(true), []);
  const place = sitePlace();
  if (place) return <Suspense fallback={null}><WebsiteAround place={place}><div id="main-content" tabIndex={-1}><AppErrorBoundary><Suspense fallback={<main className="nxq-page store-theme"><div className="empty-state" role="status">Loading…</div></main>}><AppRoutes /></Suspense></AppErrorBoundary></div></WebsiteAround></Suspense>;
  const inPortal = /^\/client(\/|$)/.test(window.location.pathname) && !ownerHere && !onStaffSide();
  return (
    <>
      {hasBackdrop(window.location.pathname) ? <PremiumBackdrop /> : null}
      {inPortal ? <Around><PortalBar area="client" /></Around> : null}
      <div id="main-content" tabIndex={-1}>{(inPortal || ownerHere) && normalizePath(window.location.pathname) !== "/client/settings" ? <Around><OwnerOnClientPage onFound={foundOwner} /></Around> : null}<AppErrorBoundary><Suspense fallback={<main className="nxq-page"><div className="empty-state" role="status">Loading Terium…</div></main>}>{ownerHere ? null : signedInPage.test(window.location.pathname) ? <TwoStepGate><AppRoutes /></TwoStepGate> : <AppRoutes />}</Suspense></AppErrorBoundary>{inPortal ? <Around><QuickLinksFooter /></Around> : null}</div>
      {inPortal ? <Around><ReportProblem /><ReferralClaimer /></Around> : null}
      {inPortal && window.location.pathname.startsWith("/client/commerce") ? <Around><GuideMe /></Around> : null}
    </>
  );
}

export default App;
