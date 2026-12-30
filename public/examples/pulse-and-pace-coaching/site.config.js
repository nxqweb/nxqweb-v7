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
  business: { name: "Pulse and Pace Coaching", type: "Fitness coach", phone: "", email: "", serviceArea: "Online" },
  brand: {
    eyebrow: "Online fitness coaching",
    headline: "Move with a plan. Keep it simple.",
    subheadline: "A fictional coaching website that explains the programs, the classes and how to get started in one clear place.",
    primaryCta: "Start a conversation",
    secondaryCta: "See the programs",
  },
  services: [
    { title: "Online Coaching", description: "A one-to-one program with a clear way to ask about getting started." },
    { title: "Group Classes", description: "A page for class types and a simple way to ask about joining." },
    { title: "Workshops", description: "Short sessions on one topic, with room to ask about dates, without inventing a schedule." },
    { title: "Meal Planning Guides", description: "A place for downloadable guides and a link to the shop." },
  ],
  trust: { heading: "A calm place to start", points: ["Clear programs", "Easy first step", "Links to classes and shop", "A simple way to ask questions"] },
  about: { heading: "Made for people who want a plan", body: "This fictional demo shows how Terium Web can give a coach a clear home for programs, classes and booking, without inventing results, testimonials or numbers." },
  pageCopy: {
    homeServicesHeading: "What we offer",
    homeServicesIntro: "A few ways to work together. The Services page has the full list.",
    servicesHeading: "What we offer",
    servicesIntro: "Pick what fits you, then get in touch.",
    aboutHeading: "About the coach",
    contactHeading: "Say hello",
    contactIntro: "Use the options below to ask about programs, classes or anything else.",
  },
  creatorLinks: {
    title: "Find us online",
    items: [
      { label: "Watch workouts", url: "https://www.youtube.com/", kind: "Watch" },
      { label: "Book an intro call", url: "https://calendly.com/", kind: "Book" },
      { label: "Visit the shop", url: "https://www.etsy.com/", kind: "Shop" },
      { label: "Follow along", url: "https://www.instagram.com/", kind: "Follow" },
    ],
  },
  seo: { title: "Pulse and Pace Coaching | Example site", description: "Fictional Terium Web example for a fitness coach." },
  leads: { enabled: false, endpoint: "", formKey: "" },
  analytics: { enabled: false, endpoint: "", ingestKey: "", consentRequired: true, consentVersion: "v1", clicks: true, scrollDepth: true, mouseTracking: false },
  demo: { fictional: true, salesUseOnly: true, liveLeadCapture: false, liveAnalytics: false },
};
siteConfig.seo = { ...siteConfig.seo, enabled: false }; // fictional businesses: no structured data
siteConfig.design = { themeKey: "forest_emerald", styleKey: "modern", scrollEffects: "gentle" };
