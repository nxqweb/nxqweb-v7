// Fictional example business for Terium Web sales. It contains no real identity, numbers, awards, prices, reviews or availability.
export const siteConfig = {
  schemaVersion: "nxq-business-v2",
  pages: [
    { id: "home", enabled: true },
    { id: "services", enabled: true },
    { id: "about", enabled: true },
    { id: "contact", enabled: true },
  ],
  business: { name: "Glosswell Detailing", type: "Car detailer", phone: "", email: "", serviceArea: "At the shop or at your door" },
  brand: {
    eyebrow: "Car detailing",
    headline: "Like the day you got the keys.",
    subheadline: "A fictional detailing shop with clear packages in words, not prices, and a quick way to ask.",
    primaryCta: "Ask about your car",
    secondaryCta: "See the services",
    logo: { src: "./brand/logo.webp", showName: true },
  },
  services: [
    { title: "Inside and Out", description: "A full clean, from the mats to the mirrors." },
    { title: "Paint Polish", description: "For light scratches and dull paint." },
    { title: "Protective Coating", description: "A layer that helps water and dirt slide off." },
    { title: "Interior Deep Clean", description: "Seats, carpets and the places crumbs hide." },
    { title: "Company Vehicles", description: "Regular care for vans and work cars." },
  ],
  trust: { heading: "How it works", points: ["Tell us the car", "We suggest what it needs", "At the shop or your door", "One car or a whole fleet"] },
  about: { heading: "Care you can see", body: "This fictional demo shows how Terium Web can give a detailing shop a website with some shine, without inventing reviews, prices or guarantees." },
  pageCopy: {
    homeServicesHeading: "Services",
    homeServicesIntro: "What people ask for most. The Services page has the full list.",
    servicesHeading: "Services",
    servicesIntro: "Not sure what it needs? Send a few words about the car.",
    aboutHeading: "About the shop",
    contactHeading: "Ask about your car",
    contactIntro: "Tell us the make, the color and what bothers you about it.",
  },
  seo: { title: "Glosswell Detailing | Example site", description: "Fictional Terium Web example for a car detailer." },
  leads: { enabled: false, endpoint: "", formKey: "" },
  analytics: { enabled: false, endpoint: "", ingestKey: "", consentRequired: true, consentVersion: "v1", clicks: true, scrollDepth: true, mouseTracking: false },
  demo: { fictional: true, salesUseOnly: true, liveLeadCapture: false, liveAnalytics: false },
};
siteConfig.seo = { ...siteConfig.seo, enabled: false }; // fictional businesses: no structured data
siteConfig.design = {"themeKey":"navy_gold","colorMode":"dark","logoSpot":"header","styleKey":"modern","scrollEffects":"off","logoSize":"medium","opening":"centered","services":"list","fonts":"sharp","corners":"soft","sections":["trust","about","services","reviews","links"],"scene":"carpaint"};
