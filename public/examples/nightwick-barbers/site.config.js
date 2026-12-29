// Fictional example business for Terium Web sales. It contains no real identity, numbers, awards, prices, reviews or availability.
export const siteConfig = {
  schemaVersion: "nxq-business-v2",
  pages: [
    { id: "home", enabled: true },
    { id: "services", enabled: true },
    { id: "about", enabled: true },
    { id: "contact", enabled: true },
  ],
  business: { name: "Nightwick Barbers", type: "Barber shop", phone: "", email: "", serviceArea: "Open late" },
  brand: {
    eyebrow: "Barber shop",
    headline: "Sharp cuts after dark.",
    subheadline: "A fictional barber shop for people who get off work late, with a short list and an easy way to ask for a chair.",
    primaryCta: "Ask for a chair",
    secondaryCta: "See the cuts",
    logo: { src: "./brand/logo.webp", showName: true },
  },
  services: [
    { title: "Haircut", description: "Clippers, scissors or both, with a clean finish." },
    { title: "Beard Trim", description: "Shape, line and a hot towel." },
    { title: "Cut and Beard", description: "Both in one sitting." },
    { title: "Kids' Cut", description: "Patient, quick and friendly." },
  ],
  trust: { heading: "The short version", points: ["Evening hours", "Walk in or ask first", "Bring a picture", "No fuss"] },
  about: { heading: "The lights stay on", body: "This fictional demo shows how Terium Web can give a barber shop a website with a night-time mood, without inventing reviews, prices or awards." },
  pageCopy: {
    homeServicesHeading: "The cuts",
    homeServicesIntro: "The short list. The Services page has the rest.",
    servicesHeading: "The cuts",
    servicesIntro: "Pick one, or show us a picture when you get here.",
    aboutHeading: "About the shop",
    contactHeading: "Ask for a chair",
    contactIntro: "Tell us which evening suits you.",
  },
  seo: { title: "Nightwick Barbers | Example site", description: "Fictional Terium Web example for a barber shop." },
  leads: { enabled: false, endpoint: "", formKey: "" },
  analytics: { enabled: false, endpoint: "", ingestKey: "", consentRequired: true, consentVersion: "v1", clicks: true, scrollDepth: true, mouseTracking: false },
  demo: { fictional: true, salesUseOnly: true, liveLeadCapture: false, liveAnalytics: false },
};
siteConfig.seo = { ...siteConfig.seo, enabled: false }; // fictional businesses: no structured data
siteConfig.design = {"themeKey":"royal_violet","colorMode":"dark","logoSpot":"header","styleKey":"modern","scrollEffects":"off","logoSize":"medium","opening":"centered","services":"list","fonts":"strong","corners":"sharp","sections":["trust","about","services","reviews","links"],"scene":"neon"};
