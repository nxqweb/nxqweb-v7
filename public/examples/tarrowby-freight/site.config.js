// Fictional example business for Terium Web sales. It contains no real identity, numbers, awards, prices, reviews or availability.
export const siteConfig = {
  schemaVersion: "nxq-business-v2",
  pages: [
    { id: "home", enabled: true },
    { id: "services", enabled: true },
    { id: "about", enabled: true },
    { id: "contact", enabled: true },
  ],
  business: { name: "Tarrowby Freight", type: "Freight and logistics company", phone: "", email: "", serviceArea: "Coast to coast" },
  brand: {
    eyebrow: "Freight and logistics",
    headline: "Your freight, moved with a plan.",
    subheadline: "A fictional logistics website that explains the services, who they are for and how to ask for a rate.",
    primaryCta: "Ask for a rate",
    secondaryCta: "See the services",
    logo: { src: "./brand/logo.webp", showName: true },
  },
  services: [
    { title: "Full Truckload", description: "One trailer, one customer, picked up and delivered as a single load." },
    { title: "Shared Loads", description: "For freight that does not fill a trailer, combined with others going the same way." },
    { title: "Temperature-Controlled", description: "For food and other goods that have to stay cold on the road." },
    { title: "Warehousing", description: "Storage, sorting and outbound orders from one place." },
    { title: "Dedicated Routes", description: "The same lanes and the same schedule, week after week." },
    { title: "Drive With Us", description: "A page for drivers and carriers who want to work together." },
  ],
  trust: { heading: "What shippers need to know first", points: ["Services in plain words", "A clear way to ask for a rate", "A page for drivers", "One contact for each account"] },
  about: { heading: "Made for companies that ship every day", body: "This fictional demo shows how Terium Web can explain a big, busy operation in a simple way, without inventing fleet sizes, customers or delivery promises." },
  pageCopy: {
    homeServicesHeading: "How we move it",
    homeServicesIntro: "The main services. The Services page has the full list.",
    servicesHeading: "How we move it",
    servicesIntro: "Find the closest fit, then ask for a rate.",
    aboutHeading: "About the company",
    contactHeading: "Ask for a rate",
    contactIntro: "Tell us what you ship, from where and to where.",
  },
  seo: { title: "Tarrowby Freight | Example site", description: "Fictional Terium Web example for a freight and logistics company." },
  leads: { enabled: false, endpoint: "", formKey: "" },
  analytics: { enabled: false, endpoint: "", ingestKey: "", consentRequired: true, consentVersion: "v1", clicks: true, scrollDepth: true, mouseTracking: false },
  demo: { fictional: true, salesUseOnly: true, liveLeadCapture: false, liveAnalytics: false },
};
siteConfig.seo = { ...siteConfig.seo, enabled: false }; // fictional businesses: no structured data
siteConfig.design = {"themeKey":"ocean_blue","colorMode":"light","logoSpot":"header","styleKey":"modern","scrollEffects":"off","logoSize":"medium","opening":"type","services":"list","fonts":"sharp","corners":"sharp","sections":["services","trust","about","reviews","links"],"brandColor":"#0f766e"};
