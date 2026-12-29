// Fictional example business for Terium Web sales. It contains no real identity, numbers, awards, prices, reviews or availability.
export const siteConfig = {
  schemaVersion: "nxq-business-v2",
  pages: [
    { id: "home", enabled: true },
    { id: "services", enabled: true },
    { id: "about", enabled: true },
    { id: "contact", enabled: true },
  ],
  business: { name: "Quillmere Law", type: "Law firm with several offices", phone: "", email: "", serviceArea: "Three offices" },
  brand: {
    eyebrow: "Law firm",
    headline: "Clear advice for serious decisions.",
    subheadline: "A fictional law firm website with practice areas, an easy first step and calm, readable pages.",
    primaryCta: "Ask for a consultation",
    secondaryCta: "See practice areas",
    logo: { src: "./brand/logo.webp", showName: true },
  },
  services: [
    { title: "Business and Contracts", description: "Agreements, partnerships and the paperwork behind a growing company." },
    { title: "Property and Leases", description: "Buying, selling and leasing, explained in plain words." },
    { title: "Employment", description: "Questions from employers and from the people who work for them." },
    { title: "Estate Planning", description: "Wills and plans for families, at a calm pace." },
    { title: "Family Matters", description: "A respectful first conversation about what comes next." },
    { title: "Disputes", description: "What the options are before anything goes to court." },
  ],
  trust: { heading: "What to expect", points: ["Plain language", "A clear first step", "The right person for the question", "Careful with your details"] },
  about: { heading: "A firm people can understand", body: "This fictional demo shows how Terium Web can present a firm with several offices and practice areas, without inventing results, rankings or lawyers." },
  pageCopy: {
    homeServicesHeading: "Practice areas",
    homeServicesIntro: "The questions people bring most often. The Services page has the full list.",
    servicesHeading: "Practice areas",
    servicesIntro: "Choose the closest one. We help you find the right person.",
    aboutHeading: "About the firm",
    contactHeading: "Ask for a consultation",
    contactIntro: "Share only the basics here. Please do not send private details in a first message.",
  },
  seo: { title: "Quillmere Law | Example site", description: "Fictional Terium Web example for a law firm with several offices." },
  leads: { enabled: false, endpoint: "", formKey: "" },
  analytics: { enabled: false, endpoint: "", ingestKey: "", consentRequired: true, consentVersion: "v1", clicks: true, scrollDepth: true, mouseTracking: false },
  demo: { fictional: true, salesUseOnly: true, liveLeadCapture: false, liveAnalytics: false },
};
siteConfig.seo = { ...siteConfig.seo, enabled: false }; // fictional businesses: no structured data
siteConfig.design = {"themeKey":"warm_earth","colorMode":"light","logoSpot":"bar_center","styleKey":"modern","scrollEffects":"off","logoSize":"medium","opening":"centered","services":"list","fonts":"classic","corners":"sharp","sections":["about","services","trust","reviews","links"],"brandColor":"#7a2e3a"};
