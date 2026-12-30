// Fictional example business for Terium Web sales. It contains no real identity, numbers, awards, prices, reviews or availability.
export const siteConfig = {
  schemaVersion: "nxq-business-v2",
  pages: [
    { id: "home", enabled: true },
    { id: "services", enabled: true },
    { id: "about", enabled: true },
    { id: "contact", enabled: true },
  ],
  business: { name: "Corvane Builders", type: "Commercial construction company", phone: "", email: "", serviceArea: "Several regions" },
  brand: {
    eyebrow: "Commercial construction",
    headline: "From first drawing to final walk-through.",
    subheadline: "A fictional builder's website that explains the kinds of projects, how a job runs and who to talk to.",
    primaryCta: "Talk about a project",
    secondaryCta: "See what we build",
    logo: { src: "./brand/logo.webp", showName: true },
  },
  services: [
    { title: "Offices and Workplaces", description: "New buildings and full interior rebuilds, planned around the people who will use them." },
    { title: "Schools and Public Buildings", description: "A clear place to describe public work and how to send an invitation to bid." },
    { title: "Warehouses and Industrial", description: "Large, simple buildings with room for docks, yards and equipment." },
    { title: "Renovation While You Stay Open", description: "Work in stages, so part of the building can stay in use." },
    { title: "Preconstruction Planning", description: "Early help with scope, order of work and materials before anything is dug." },
    { title: "Trade Partner Sign-Up", description: "A way for subcontractors to introduce themselves and say what they do." },
  ],
  trust: { heading: "How a project stays clear", points: ["One contact per project", "Plans before promises", "Regular site updates", "Room for trade partners"] },
  about: { heading: "Built for long projects", body: "This fictional demo shows how Terium Web can give a larger builder one clear website for clients, public buyers and trade partners, without inventing projects, awards or numbers." },
  pageCopy: {
    homeServicesHeading: "What we build",
    homeServicesIntro: "A few kinds of projects. The Services page has the full list.",
    servicesHeading: "What we build",
    servicesIntro: "Pick the closest fit. The first talk is about what you need.",
    aboutHeading: "About the company",
    contactHeading: "Start a conversation",
    contactIntro: "Tell us about the project, or introduce your trade.",
  },
  seo: { title: "Corvane Builders | Example site", description: "Fictional Terium Web example for a commercial construction company." },
  leads: { enabled: false, endpoint: "", formKey: "" },
  analytics: { enabled: false, endpoint: "", ingestKey: "", consentRequired: true, consentVersion: "v1", clicks: true, scrollDepth: true, mouseTracking: false },
  demo: { fictional: true, salesUseOnly: true, liveLeadCapture: false, liveAnalytics: false },
};
siteConfig.seo = { ...siteConfig.seo, enabled: false }; // fictional businesses: no structured data
siteConfig.design = {"themeKey":"navy_gold","colorMode":"dark","logoSpot":"header","styleKey":"modern","scrollEffects":"off","logoSize":"medium","opening":"split","services":"cards","fonts":"strong","corners":"sharp","sections":["services","reviews","trust","about","links"],"scene":"blueprint"};
