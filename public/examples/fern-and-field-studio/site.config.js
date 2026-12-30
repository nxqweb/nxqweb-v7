// Fictional example creator for Terium Web sales (elegant style, gentle scroll reveal, links section). It contains no real identity, numbers, awards, sponsors, prices or availability.
// The links point at the front pages of well-known services only, to show what a links section looks like; they are not this studio's accounts.
export const siteConfig = {
  schemaVersion: "nxq-business-v2",
  pages: [
    { id: "home", enabled: true },
    { id: "services", enabled: true },
    { id: "about", enabled: true },
    { id: "contact", enabled: true },
  ],
  business: { name: "Fern and Field Studio", type: "Video and podcast studio", phone: "", email: "", serviceArea: "Online" },
  brand: {
    eyebrow: "Video and podcast studio",
    headline: "Stories worth pressing play on. Made slowly, shared openly.",
    subheadline: "A fictional creator website that puts the videos, the podcast, the shop and the booking link in one calm place.",
    primaryCta: "Get in touch",
    secondaryCta: "See what we make",
  },
  services: [
    { title: "Video Episodes", description: "A home for long-form videos, with a clear way to start watching." },
    { title: "Podcast", description: "Where listeners find every episode and the places to follow along." },
    { title: "Brand Collaborations", description: "A simple way for brands to reach out about working together, without published rates or promises." },
    { title: "Shop and Merch", description: "A direct link to the shop, so fans can find products in one tap." },
    { title: "Bookings", description: "A booking link for calls, talks and workshops, without inventing availability." },
  ],
  trust: { heading: "Everything fans and partners need, in one place", points: ["Watch and listen links", "Shop in one tap", "Easy booking", "A simple way to collaborate"] },
  about: { heading: "Made for people who like to press play", body: "This fictional demo shows how Terium Web can give a creator a calm, elegant home for videos, podcasts, shop links and booking, without inventing numbers, awards or sponsors." },
  // Creator wording for the headings that otherwise use the template's default words.
  pageCopy: {
    homeServicesHeading: "What we make",
    homeServicesIntro: "A few of the ways to watch, listen and work together. The Services page has the full list.",
    servicesHeading: "What we make",
    servicesIntro: "Pick what you are here for: watch, listen, shop or get in touch.",
    aboutHeading: "About the studio",
    contactHeading: "Say hello",
    contactIntro: "Use the options below to reach the studio about collaborations, bookings or anything else.",
  },
  creatorLinks: {
    title: "Find us online",
    items: [
      { label: "Watch the videos", url: "https://www.youtube.com/", kind: "Watch" },
      { label: "Visit the shop", url: "https://www.etsy.com/", kind: "Shop" },
      { label: "Book a call", url: "https://calendly.com/", kind: "Book" },
      { label: "Follow along", url: "https://www.instagram.com/", kind: "Follow" },
    ],
  },
  seo: { title: "Fern and Field Studio | Example site", description: "Fictional Terium Web example for a video and podcast creator." },
  leads: { enabled: false, endpoint: "", formKey: "" },
  analytics: { enabled: false, endpoint: "", ingestKey: "", consentRequired: true, consentVersion: "v1", clicks: true, scrollDepth: true, mouseTracking: false },
  demo: { fictional: true, salesUseOnly: true, liveLeadCapture: false, liveAnalytics: false },
};
siteConfig.seo = { ...siteConfig.seo, enabled: false }; // fictional businesses: no structured data
siteConfig.design = { themeKey: "charcoal_gold", styleKey: "signature", scrollEffects: "gentle" };
