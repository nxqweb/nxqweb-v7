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
  business: { name: "Cozy Quest Streams", type: "Streamer and gamer", phone: "", email: "", serviceArea: "Online" },
  brand: {
    eyebrow: "Games, chat and community",
    headline: "Cozy games. Good company.",
    subheadline: "A fictional streamer website that puts the schedule link, the community and the support links in one friendly place.",
    primaryCta: "Join the community",
    secondaryCta: "See what we do",
  },
  services: [
    { title: "Live Streams", description: "A home for the stream, with a clear way to start watching." },
    { title: "Community", description: "A friendly place to find the community and the ways to join in." },
    { title: "Support the Channel", description: "Links for fans who want to support the channel, without inventing perks." },
    { title: "Collaborations", description: "A simple way for other creators and brands to reach out." },
  ],
  trust: { heading: "Everything viewers need", points: ["Watch link", "Community link", "Support links", "Easy collaboration contact"] },
  about: { heading: "Made for people who like good company", body: "This fictional demo shows how Terium Web can give a streamer a friendly home for the stream, the community and support links, without inventing follower counts or sponsors." },
  pageCopy: {
    homeServicesHeading: "What we do",
    homeServicesIntro: "A few highlights. The Services page has the full list.",
    servicesHeading: "What we do",
    servicesIntro: "Pick what you are here for, then get in touch.",
    aboutHeading: "Who we are",
    contactHeading: "Say hello",
    contactIntro: "Use the options below to reach out about collaborations or anything else.",
  },
  creatorLinks: {
    title: "Find us online",
    items: [
      { label: "Watch live", url: "https://www.twitch.tv/", kind: "Watch" },
      { label: "Join the community", url: "https://discord.com/", kind: "Follow" },
      { label: "Support the channel", url: "https://ko-fi.com/", kind: "Support" },
      { label: "Watch the videos", url: "https://www.youtube.com/", kind: "Watch" },
    ],
  },
  seo: { title: "Cozy Quest Streams | Example site", description: "Fictional Terium Web example for a streamer." },
  leads: { enabled: false, endpoint: "", formKey: "" },
  analytics: { enabled: false, endpoint: "", ingestKey: "", consentRequired: true, consentVersion: "v1", clicks: true, scrollDepth: true, mouseTracking: false },
  demo: { fictional: true, salesUseOnly: true, liveLeadCapture: false, liveAnalytics: false },
};
siteConfig.seo = { ...siteConfig.seo, enabled: false }; // fictional businesses: no structured data
siteConfig.design = { themeKey: "royal_violet", styleKey: "modern", scrollEffects: "gentle" };
