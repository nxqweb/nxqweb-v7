// Fictional example creator for Terium Web sales. It contains no real identity, numbers, awards, sponsors, prices, reviews or availability.
// The links point at the front pages of well-known services only, to show what a links section looks like; they are not this creator's accounts.
export const siteConfig = {
  schemaVersion: "nxq-business-v2",
  pages: [
    { id: "home", enabled: true },
    { id: "services", enabled: true },
    { id: "about", enabled: true },
    { id: "contact", enabled: true },
  ],
  business: { name: "Amber Lane Photography", type: "Photographer", phone: "", email: "", serviceArea: "Online" },
  brand: {
    eyebrow: "Portrait and event photography",
    headline: "Pictures worth keeping. Made with care.",
    subheadline: "A fictional photographer website that shows the kinds of sessions on offer and how to ask about a booking.",
    primaryCta: "Ask about a session",
    secondaryCta: "See the sessions",
  },
  services: [
    { title: "Portrait Sessions", description: "A page for portrait styles and a simple way to ask about a booking." },
    { title: "Event Photography", description: "A request path for events, with room for the date and place, without inventing availability." },
    { title: "Prints and Albums", description: "A direct link to the shop for prints." },
    { title: "Brand Photos", description: "A request path for small brands that need photos for their own site." },
  ],
  trust: { heading: "A clear path from idea to booking", points: ["Session types explained", "Easy booking request", "Print shop link", "Simple questions welcome"] },
  about: { heading: "Made for people who care about pictures", body: "This fictional demo shows how Terium Web can give a photographer a calm, elegant home for sessions, prints and booking, without inventing reviews, awards or prices." },
  pageCopy: {
    homeServicesHeading: "Sessions",
    homeServicesIntro: "A few of the ways to work together. The Services page has the full list.",
    servicesHeading: "Sessions",
    servicesIntro: "Pick what you are here for, then get in touch.",
    aboutHeading: "About the photographer",
    contactHeading: "Say hello",
    contactIntro: "Use the options below to ask about a session or anything else.",
  },
  creatorLinks: {
    title: "Find us online",
    items: [
      { label: "See more on Instagram", url: "https://www.instagram.com/", kind: "Follow" },
      { label: "Book a session", url: "https://calendly.com/", kind: "Book" },
      { label: "Browse the print shop", url: "https://www.etsy.com/", kind: "Shop" },
    ],
  },
  seo: { title: "Amber Lane Photography | Example site", description: "Fictional Terium Web example for a photographer." },
  leads: { enabled: false, endpoint: "", formKey: "" },
  analytics: { enabled: false, endpoint: "", ingestKey: "", consentRequired: true, consentVersion: "v1", clicks: true, scrollDepth: true, mouseTracking: false },
  demo: { fictional: true, salesUseOnly: true, liveLeadCapture: false, liveAnalytics: false },
};
siteConfig.seo = { ...siteConfig.seo, enabled: false }; // fictional businesses: no structured data
siteConfig.design = { themeKey: "royal_violet", styleKey: "signature", scrollEffects: "off" };
