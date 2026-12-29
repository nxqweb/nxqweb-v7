// The "Quick links" cards at the bottom of the client portal home and the Commerce pages. They exist so a client never has to know a web address: every page of the
// portal is one tap away. Plain data (no React) so a test can check every address against the real routes in App.tsx.
export type QuickLinkIcon =
  | "business" | "leads" | "changes" | "analytics" | "reports" | "funnel" | "seo" | "locations" | "health" | "domain" | "files" | "billing" | "journey" | "history"
  | "shield" | "notifications" | "privacy" | "rewards" | "reviews" | "settings" | "assistant" | "attention" | "booking" | "members"
  | "account"
  | "dashboard" | "tutorial" | "products" | "photos" | "store" | "orders" | "setup" | "inventory" | "categories" | "catalog" | "preview" | "content" | "requests" | "usage" | "readiness";

export type QuickLinkItem = { href: string; label: string; hint: string; icon: QuickLinkIcon };

export const portalQuickLinks: QuickLinkItem[] = [
  { href: "/client/business", label: "Business workspace", hint: "Leads, changes, analytics and reports in one place", icon: "business" },
  { href: "/client/business/leads", label: "Leads", hint: "People who contacted your website", icon: "leads" },
  { href: "/client/business/changes", label: "Website changes", hint: "Ask for an update or a redesign", icon: "changes" },
  { href: "/client/business/analytics", label: "Analytics", hint: "Visits, clicks and scrolling", icon: "analytics" },
  { href: "/client/business/reports", label: "Reports", hint: "Your monthly report", icon: "reports" },
  { href: "/client/business/funnel", label: "Lead funnel", hint: "Where your leads come from", icon: "funnel" },
  { href: "/client/business/seo", label: "SEO", hint: "How you show up in search", icon: "seo" },
  { href: "/client/business/locations", label: "Locations", hint: "Your business locations", icon: "locations" },
  { href: "/client/shield", label: "Shield", hint: "What we watch and what we kept out", icon: "shield" },
  { href: "/client/health", label: "Website health", hint: "Uptime, SSL and every recent check", icon: "health" },
  { href: "/client/domain", label: "Domain", hint: "Connect your own web address", icon: "domain" },
  { href: "/client/files", label: "Files", hint: "Logos, photos and documents", icon: "files" },
  { href: "/client/account", label: "Account", hint: "Your plan, usage, payments and details", icon: "account" },
  { href: "/client/billing", label: "Billing", hint: "Your plan and payments", icon: "billing" },
  { href: "/client/journey", label: "Journey", hint: "Every step from setup to launch", icon: "journey" },
  { href: "/client/history", label: "What we did", hint: "A record of the work done for you", icon: "history" },
  { href: "/client/reviews", label: "Get reviews", hint: "A link and QR code for customer reviews", icon: "reviews" },
  { href: "/client/rewards", label: "Rewards", hint: "Refer a business and earn", icon: "rewards" },
  { href: "/client/notifications", label: "Notifications", hint: "Choose what you hear about", icon: "notifications" },
  { href: "/client/security-privacy", label: "Security and privacy", hint: "Your data and your rights", icon: "privacy" },
  { href: "/client/settings", label: "Settings", hint: "Your account and plan", icon: "settings" },
  { href: "/client/help", label: "Help", hint: "Answers, and how to do things step by step", icon: "tutorial" },
];

// Shown only when the "My assistant" switch (src/lib/siteAssistantConfig.ts) is on, so no client is sent to a page that says it is not switched on.
export const assistantQuickLink: QuickLinkItem = { href: "/client/assistant", label: "My assistant", hint: "Questions and answers your website can reply with", icon: "assistant" };
// Shown only when the screen attention map switch (src/lib/screenAttentionMapConfig.ts) is on.
// Shown only when the Booking and Members switches (src/lib/bookingConfig.ts, src/lib/membershipConfig.ts) are on.
export const bookingQuickLink: QuickLinkItem = { href: "/client/booking", label: "Appointment requests", hint: "Let customers ask for a time; you follow up", icon: "booking" };
export const membersQuickLink: QuickLinkItem = { href: "/client/members", label: "Members", hint: "Track your store's members and renewals", icon: "members" };
// Shown in the portal's "All pages" list only while staff logins (src/lib/staffConfig.ts) are on.
export const teamQuickLink: QuickLinkItem = { href: "/client/team", label: "Team", hint: "A login of their own for everybody who helps you", icon: "account" };
// Reached from the booking screen, so it has no card in the grid; the portal search can still find it (only for clients who have Booking).
export const todayQuickLink: QuickLinkItem = { href: "/client/today", label: "Today", hint: "Who is booked today and what is waiting", icon: "booking" };
export const attentionQuickLink: QuickLinkItem = { href: "/client/attention", label: "Screen attention map", hint: "Where visitors look on the screen (Intelligence)", icon: "attention" };

export const commerceQuickLinks: QuickLinkItem[] = [
  { href: "/client/commerce", label: "Dashboard", hint: "Your store at a glance", icon: "dashboard" },
  { href: "/client/commerce/tutorial", label: "Tutorial", hint: "Launch your store step by step", icon: "tutorial" },
  { href: "/client/commerce/products", label: "Products", hint: "Add and edit what you sell", icon: "products" },
  { href: "/client/commerce/import", label: "Bring in a spreadsheet", hint: "Add your whole product list at once", icon: "files" },
  { href: "/client/commerce/images", label: "Photos", hint: "Add pictures to your products", icon: "photos" },
  { href: "/client/commerce/live", label: "Live store", hint: "Open your store and copy its link", icon: "store" },
  { href: "/client/commerce/orders", label: "Orders", hint: "See orders and confirm payments", icon: "orders" },
  { href: "/client/commerce/setup", label: "Setup", hint: "Tell us how your store works", icon: "setup" },
  { href: "/client/commerce/inventory", label: "Inventory", hint: "Stock levels", icon: "inventory" },
  { href: "/client/commerce/categories", label: "Categories", hint: "Group your products", icon: "categories" },
  { href: "/client/commerce/catalog", label: "Catalog", hint: "Your whole catalog", icon: "catalog" },
  { href: "/client/commerce/preview", label: "Preview", hint: "See your store like a customer", icon: "preview" },
  { href: "/client/commerce/content", label: "Website content", hint: "Words and pictures on your store site", icon: "content" },
  { href: "/client/commerce/requests", label: "Customer requests", hint: "Custom orders and questions from your customers", icon: "requests" },
  { href: "/client/commerce/usage", label: "Usage", hint: "What your plan includes", icon: "usage" },
  { href: "/client/commerce/readiness", label: "Readiness", hint: "What is left before you open", icon: "readiness" },
];

export type QuickLinkSet = { id: string; title: string; intro: string; links: QuickLinkItem[] };

// Every page of the client portal this client can open. "Find anything" on the portal home searches these; the tabs and More lead to the same pages.
export function portalLinks(options: { assistant?: boolean; attention?: boolean; booking?: boolean; members?: boolean } = {}): QuickLinkItem[] {
  return [...portalQuickLinks.slice(0, 17), ...(options.assistant ? [assistantQuickLink] : []), ...(options.attention ? [attentionQuickLink] : []), ...(options.booking ? [bookingQuickLink] : []), ...(options.members ? [membersQuickLink] : []), ...portalQuickLinks.slice(17)];
}

// Which set of cards (if any) belongs at the bottom of a page. Only the Commerce pages get one: the portal home has the tabs, More and "Find anything" already.
export function quickLinksForPath(pathname: string): QuickLinkSet | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (path === "/client/commerce" || path.startsWith("/client/commerce/")) return { id: "commerce", title: "Everything in your store", intro: "Tap any card to go straight there.", links: commerceQuickLinks };
  return null;
}
