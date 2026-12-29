// Fictional example business for Terium Web sales. It contains no real identity, numbers, awards, prices, reviews or availability.
export const siteConfig = {
  schemaVersion: "nxq-business-v2",
  pages: [
    { id: "home", enabled: true },
    { id: "services", enabled: true },
    { id: "about", enabled: true },
    { id: "contact", enabled: true },
  ],
  business: { name: "Sudsworth Pet Grooming", type: "Pet groomer", phone: "", email: "", serviceArea: "The whole neighborhood" },
  brand: {
    eyebrow: "Dog and cat grooming",
    headline: "Muddy in. Fluffy out.",
    subheadline: "A fictional grooming shop with baths, trims and an easy way to tell us about your pet.",
    primaryCta: "Ask for a spot",
    secondaryCta: "See what we do",
    logo: { src: "./brand/logo.webp", showName: true },
  },
  services: [
    { title: "Bath and Brush", description: "A gentle wash, a warm dry and a good brush." },
    { title: "Full Groom", description: "Bath, trim, ears and nails in one visit." },
    { title: "Nails Only", description: "In and out, for pets who do not need the rest." },
    { title: "Puppy's First Visit", description: "A short, slow visit to get used to the sounds." },
  ],
  trust: { heading: "Good for nervous pets too", points: ["Gentle and slow", "Tell us their quirks", "Dogs and cats", "Easy to ask"] },
  about: { heading: "We talk to the pets, too", body: "This fictional demo shows how Terium Web can give a pet business a playful website that is still easy to use, without inventing reviews, prices or promises." },
  pageCopy: {
    homeServicesHeading: "What we do",
    homeServicesIntro: "The favorites. The Services page has the full list.",
    servicesHeading: "What we do",
    servicesIntro: "Tell us about your pet and we suggest the right visit.",
    aboutHeading: "About the shop",
    contactHeading: "Ask for a spot",
    contactIntro: "Tell us your pet's name, breed and anything we should know.",
  },
  seo: { title: "Sudsworth Pet Grooming | Example site", description: "Fictional Terium Web example for a pet groomer." },
  leads: { enabled: false, endpoint: "", formKey: "" },
  analytics: { enabled: false, endpoint: "", ingestKey: "", consentRequired: true, consentVersion: "v1", clicks: true, scrollDepth: true, mouseTracking: false },
  demo: { fictional: true, salesUseOnly: true, liveLeadCapture: false, liveAnalytics: false },
};
siteConfig.seo = { ...siteConfig.seo, enabled: false }; // fictional businesses: no structured data
siteConfig.design = {"themeKey":"ocean_blue","colorMode":"light","logoSpot":"header","styleKey":"modern","scrollEffects":"off","logoSize":"medium","opening":"centered","services":"cards","fonts":"friendly","corners":"round","sections":["about","services","trust","reviews","links"],"scene":"bubbles"};
