// Fictional example business for Terium Web sales. It contains no real identity, numbers, awards, prices, reviews or availability.
export const siteConfig = {
  schemaVersion: "nxq-business-v2",
  pages: [
    { id: "home", enabled: true },
    { id: "services", enabled: true },
    { id: "about", enabled: true },
    { id: "contact", enabled: true },
  ],
  business: { name: "Bluestep Pools", type: "Pool service", phone: "", email: "", serviceArea: "Your town and the towns nearby" },
  brand: {
    eyebrow: "Pool care and repair",
    headline: "Clear water, all season.",
    subheadline: "A fictional pool company with weekly care, repairs and an easy way to ask for a visit.",
    primaryCta: "Ask for a visit",
    secondaryCta: "See pool services",
    logo: { src: "./brand/logo.webp", showName: true },
  },
  services: [
    { title: "Weekly Pool Care", description: "Skimming, brushing and a water check on a regular day." },
    { title: "Opening and Closing", description: "Getting the pool ready for summer and safe for winter." },
    { title: "Pumps and Heaters", description: "A look at what is not running right and what could fix it." },
    { title: "Green Pool Clean-Up", description: "For water that has turned, step by step back to clear." },
  ],
  trust: { heading: "Simple pool care", points: ["A regular day", "Plain explanations", "Repairs and care together", "Easy to reach"] },
  about: { heading: "More swimming, less scrubbing", body: "This fictional demo shows how Terium Web can give a pool company a website that looks like its work, without inventing reviews, prices or guarantees." },
  pageCopy: {
    homeServicesHeading: "Pool services",
    homeServicesIntro: "What people ask for most. The Services page has the full list.",
    servicesHeading: "Pool services",
    servicesIntro: "Tell us what the water looks like and we take it from there.",
    aboutHeading: "About us",
    contactHeading: "Ask for a visit",
    contactIntro: "Tell us about your pool and what you need.",
  },
  seo: { title: "Bluestep Pools | Example site", description: "Fictional Terium Web example for a pool service." },
  leads: { enabled: false, endpoint: "", formKey: "" },
  analytics: { enabled: false, endpoint: "", ingestKey: "", consentRequired: true, consentVersion: "v1", clicks: true, scrollDepth: true, mouseTracking: false },
  demo: { fictional: true, salesUseOnly: true, liveLeadCapture: false, liveAnalytics: false },
};
siteConfig.seo = { ...siteConfig.seo, enabled: false }; // fictional businesses: no structured data
siteConfig.design = {"themeKey":"ocean_blue","colorMode":"light","logoSpot":"header","styleKey":"modern","scrollEffects":"off","logoSize":"medium","opening":"type","services":"list","fonts":"friendly","corners":"round","sections":["about","services","trust","reviews","links"],"scene":"pool"};
