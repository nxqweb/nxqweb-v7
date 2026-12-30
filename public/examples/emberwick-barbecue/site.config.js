// Fictional example business for Terium Web sales. It contains no real identity, numbers, awards, prices, reviews or availability.
export const siteConfig = {
  schemaVersion: "nxq-business-v2",
  pages: [
    { id: "home", enabled: true },
    { id: "services", enabled: true },
    { id: "about", enabled: true },
    { id: "contact", enabled: true },
  ],
  business: { name: "Emberwick Barbecue", type: "Barbecue restaurant", phone: "", email: "", serviceArea: "Downtown" },
  brand: {
    eyebrow: "Wood-fired barbecue",
    headline: "Low heat. Long nights. Big plates.",
    subheadline: "A fictional barbecue house with a menu, catering and an easy way to plan a big table.",
    primaryCta: "Plan a big table",
    secondaryCta: "See the menu",
    logo: { src: "./brand/logo.webp", showName: true },
  },
  services: [
    { title: "Smoked Plates", description: "Brisket, ribs and chicken, cooked slowly over wood." },
    { title: "Sandwiches", description: "The same smoke, easier to carry." },
    { title: "Sides", description: "Beans, greens, corn bread and pickles." },
    { title: "Catering", description: "Trays for offices, parties and game day." },
    { title: "Big Tables", description: "A simple way to ask about a group." },
  ],
  trust: { heading: "Good to know", points: ["Cooked over wood", "A menu you can read on a phone", "Catering trays", "Room for groups"] },
  about: { heading: "The fire comes first", body: "This fictional demo shows how Terium Web can give a restaurant a website with its own mood, without inventing reviews, prices or awards." },
  pageCopy: {
    homeServicesHeading: "From the smoker",
    homeServicesIntro: "A taste of it. The Services page has the full list.",
    servicesHeading: "The menu",
    servicesIntro: "Ask us what is on today.",
    aboutHeading: "About the place",
    contactHeading: "Plan a big table",
    contactIntro: "Tell us how many people and which day.",
  },
  seo: { title: "Emberwick Barbecue | Example site", description: "Fictional Terium Web example for a barbecue restaurant." },
  leads: { enabled: false, endpoint: "", formKey: "" },
  analytics: { enabled: false, endpoint: "", ingestKey: "", consentRequired: true, consentVersion: "v1", clicks: true, scrollDepth: true, mouseTracking: false },
  demo: { fictional: true, salesUseOnly: true, liveLeadCapture: false, liveAnalytics: false },
};
siteConfig.seo = { ...siteConfig.seo, enabled: false }; // fictional businesses: no structured data
siteConfig.design = {"themeKey":"bold_red","colorMode":"dark","logoSpot":"header","styleKey":"modern","scrollEffects":"off","logoSize":"medium","opening":"type","services":"list","fonts":"strong","corners":"sharp","sections":["services","reviews","trust","about","links"],"scene":"coals"};
