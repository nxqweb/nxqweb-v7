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
  business: { name: "Lantern Hollow", type: "Musician and band", phone: "", email: "", serviceArea: "Online" },
  brand: {
    eyebrow: "Music and live shows",
    headline: "Songs for late nights. Shows worth the trip.",
    subheadline: "A fictional band website that gathers the music, the shows, the merch and the booking link in one calm place.",
    primaryCta: "Get in touch",
    secondaryCta: "See what we offer",
  },
  services: [
    { title: "Music", description: "A home for releases, with a clear way to start listening." },
    { title: "Live Shows", description: "A page for show information and a simple way to ask about booking, without inventing dates." },
    { title: "Merch", description: "A direct link to the shop, so fans can find products in one tap." },
    { title: "Press and Booking", description: "A simple way for venues and press to reach out." },
  ],
  trust: { heading: "Everything fans and venues need", points: ["Listen links", "Show information", "Shop in one tap", "Easy booking contact"] },
  about: { heading: "Made for people who love live music", body: "This fictional demo shows how Terium Web can give a band an elegant home for music, shows and merch, without inventing awards, numbers or tour dates." },
  pageCopy: {
    homeServicesHeading: "Music and more",
    homeServicesIntro: "A few highlights. The Services page has the full list.",
    servicesHeading: "Music and more",
    servicesIntro: "Pick what you are here for, then get in touch.",
    aboutHeading: "Who we are",
    contactHeading: "Say hello",
    contactIntro: "Use the options below to reach out about shows, press or anything else.",
  },
  creatorLinks: {
    title: "Find us online",
    items: [
      { label: "Watch on video", url: "https://www.youtube.com/", kind: "Watch" },
      { label: "Listen to the music", url: "https://www.spotify.com/", kind: "Link" },
      { label: "Visit the merch shop", url: "https://www.etsy.com/", kind: "Shop" },
      { label: "Follow the band", url: "https://www.instagram.com/", kind: "Follow" },
    ],
  },
  seo: { title: "Lantern Hollow | Example site", description: "Fictional Terium Web example for a musician or band." },
  leads: { enabled: false, endpoint: "", formKey: "" },
  analytics: { enabled: false, endpoint: "", ingestKey: "", consentRequired: true, consentVersion: "v1", clicks: true, scrollDepth: true, mouseTracking: false },
  demo: { fictional: true, salesUseOnly: true, liveLeadCapture: false, liveAnalytics: false },
};
siteConfig.seo = { ...siteConfig.seo, enabled: false }; // fictional businesses: no structured data
siteConfig.design = { themeKey: "midnight_blue", styleKey: "signature", scrollEffects: "gentle" };
