// Fictional example business for Terium Web sales. It contains no real identity, numbers, awards, prices, reviews or availability.
export const siteConfig = {
  schemaVersion: "nxq-business-v2",
  pages: [
    { id: "home", enabled: true },
    { id: "services", enabled: true },
    { id: "about", enabled: true },
    { id: "contact", enabled: true },
  ],
  business: { name: "Larkmoor Hotels", type: "Hotel group", phone: "", email: "", serviceArea: "By the sea and in the city" },
  brand: {
    eyebrow: "A small family of hotels",
    headline: "Slow mornings, wherever you wake up.",
    subheadline: "A fictional hotel group with one website for rooms, gatherings and dining, and a simple way to ask about a stay.",
    primaryCta: "Ask about a stay",
    secondaryCta: "See what we offer",
    logo: { src: "./brand/logo.webp", showName: true },
  },
  services: [
    { title: "Rooms and Suites", description: "A page for each kind of room, with what is in it and who it suits." },
    { title: "Weddings and Gatherings", description: "Spaces for a small dinner or a full weekend, and how to ask about a date." },
    { title: "Meetings and Retreats", description: "Quiet rooms for teams, with food and an outdoor break." },
    { title: "Dining", description: "Breakfast by the window and a short menu in the evening." },
    { title: "Longer Stays", description: "For people who are here for work or between homes." },
    { title: "Group Bookings", description: "One contact for a block of rooms." },
  ],
  trust: { heading: "Before you arrive", points: ["Rooms explained clearly", "One place for every hotel", "Easy to ask about a date", "Quiet by design"] },
  about: { heading: "One website for the whole group", body: "This fictional demo shows how Terium Web can bring several hotels together on one calm website, without inventing ratings, prices or guests." },
  pageCopy: {
    homeServicesHeading: "Stay, eat, gather",
    homeServicesIntro: "A first look. The Services page has the full list.",
    servicesHeading: "Stay, eat, gather",
    servicesIntro: "Pick what brings you here, then ask us about it.",
    aboutHeading: "About the hotels",
    contactHeading: "Ask about a stay",
    contactIntro: "Tell us when you would like to come and what for.",
  },
  seo: { title: "Larkmoor Hotels | Example site", description: "Fictional Terium Web example for a hotel group." },
  leads: { enabled: false, endpoint: "", formKey: "" },
  analytics: { enabled: false, endpoint: "", ingestKey: "", consentRequired: true, consentVersion: "v1", clicks: true, scrollDepth: true, mouseTracking: false },
  demo: { fictional: true, salesUseOnly: true, liveLeadCapture: false, liveAnalytics: false },
};
siteConfig.seo = { ...siteConfig.seo, enabled: false }; // fictional businesses: no structured data
siteConfig.design = {"themeKey":"fresh_green","colorMode":"light","logoSpot":"centered","styleKey":"signature","scrollEffects":"gentle","logoSize":"medium","opening":"centered","services":"cards","fonts":"crafted","corners":"soft","sections":["trust","about","services","reviews","links"],"brandColor":"#2f5d62"};
