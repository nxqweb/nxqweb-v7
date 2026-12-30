// Fictional example business for Terium Web sales. It contains no real identity, numbers, awards, prices, reviews or availability.
export const siteConfig = {
  schemaVersion: "nxq-business-v2",
  pages: [
    { id: "home", enabled: true },
    { id: "services", enabled: true },
    { id: "about", enabled: true },
    { id: "contact", enabled: true },
  ],
  business: { name: "Vellumere Nails", type: "Nail studio", phone: "", email: "", serviceArea: "By appointment" },
  brand: {
    eyebrow: "Nail studio",
    headline: "A quiet hour for your hands.",
    subheadline: "A fictional nail studio with a short list of services and a gentle way to ask for a time.",
    primaryCta: "Ask for a time",
    secondaryCta: "See the services",
    logo: { src: "./brand/logo.webp", showName: true },
  },
  services: [
    { title: "Manicure", description: "Shape, care and color, at an easy pace." },
    { title: "Pedicure", description: "A warm soak and tidy, finished nails." },
    { title: "Gel Color", description: "For color that should stay a while." },
    { title: "Nail Art", description: "Small details or a full set, from a picture you like." },
  ],
  trust: { heading: "Calm by design", points: ["Unhurried appointments", "A short, clear list", "Bring a picture", "Easy to ask"] },
  about: { heading: "Made for slowing down", body: "This fictional demo shows how Terium Web can give a studio a soft, elegant website, without inventing reviews, prices or promises." },
  pageCopy: {
    homeServicesHeading: "Services",
    homeServicesIntro: "A few favorites. The Services page has the full list.",
    servicesHeading: "Services",
    servicesIntro: "Pick one, or tell us what you have in mind.",
    aboutHeading: "About the studio",
    contactHeading: "Ask for a time",
    contactIntro: "Tell us what you would like and which days suit you.",
  },
  seo: { title: "Vellumere Nails | Example site", description: "Fictional Terium Web example for a nail studio." },
  leads: { enabled: false, endpoint: "", formKey: "" },
  analytics: { enabled: false, endpoint: "", ingestKey: "", consentRequired: true, consentVersion: "v1", clicks: true, scrollDepth: true, mouseTracking: false },
  demo: { fictional: true, salesUseOnly: true, liveLeadCapture: false, liveAnalytics: false },
};
siteConfig.seo = { ...siteConfig.seo, enabled: false }; // fictional businesses: no structured data
siteConfig.design = {"themeKey":"soft_pastel","colorMode":"light","logoSpot":"header","styleKey":"signature","scrollEffects":"off","logoSize":"medium","opening":"centered","services":"tiles","fonts":"classic","corners":"soft","sections":["trust","about","services","reviews","links"],"scene":"silk"};
