// The words of the Why Terium page (/why). Rule: only what the product does today. Every reason and every "we do" line has its proof in scripts/test-why-page.mjs, a place in the code
// that does it; a line without proof, or a proof that is gone, fails the test. No numbers about clients, no promises about results, no prices, no other companies.
export type Reason = { key: string; title: string; body: string; look: string; href?: string };

export const reasons: Reason[] = [
  { key: "job", title: "You get a website, not another job", body: "You answer five short steps about your business. We design it, write it from your answers, put it online and look after it.", look: "You watch it take shape while you answer.", href: "/#process" },
  { key: "first", title: "You look before you pay", body: "Making an account costs nothing, and you see a preview of your own site first. A person reads what you sent and asks if something is missing.", look: "See what a finished site can look like.", href: "/examples" },
  { key: "own-look", title: "It looks like your business", body: "Your colors, your logo where you want it, five ways to open the page, six kinds of lettering and nine moving backgrounds. We put the mix together for you, or you pick.", look: "Open two examples side by side.", href: "/examples" },
  { key: "found", title: "Made to be read, by people and by machines", body: "Your words are in the page itself, so Google and AI assistants can read them. The text is easy to read on a phone, and the menu works without a mouse.", look: "See what each plan adds for search.", href: "/plans" },
  { key: "see", title: "You see what happens", body: "Ask for a change in your portal and follow it there. A list shows every launch, check-up and change with its date, and the health page shows only checks we really ran.", look: "Try the sample portal on our front page.", href: "/#workspace" },
  { key: "yours", title: "What is yours stays yours", body: "The domain is in your own name. Your words, photos and logo stay your property. You can download a copy of your data yourself, and ask to cancel any time.", look: "Read how we handle your information.", href: "/privacy" },
];

export type Share = { key: string; task: string; we: string; you: string };
export const shares: Share[] = [
  { key: "start", task: "Getting online", we: "Design, words, hosting and the secure lock", you: "Answer a few questions, and send photos if you have them" },
  { key: "care", task: "Keeping it well", we: "Regular check-ups, and we look into what they find", you: "Tell us when something changes, like your hours" },
  { key: "changes", task: "Changing something", we: "Make the change and show you when it is done", you: "Ask in your portal, in your own words" },
  { key: "customers", task: "New customers", we: "Put an easy way to reach you on the site, and every inquiry in one list", you: "Answer them" },
  { key: "address", task: "Your web address", we: "Show you the settings, connect it and keep an eye on it", you: "Buy it in your own name and keep it" },
];

export const straight = [
  { title: "Will I be first on Google?", body: "Nobody can honestly promise that, and we don't. We also don't promise a number of visitors, inquiries or sales. We build it the right way and show you what happens." },
  { title: "Where are your reviews?", body: "You will only see results here from real clients who said yes to showing them. Until then that spot stays empty. The example websites are made-up businesses, and they say so." },
  { title: "Can you do everything?", body: "No. Some things are open now and some are still being built. The plans page says which is which." },
  { title: "Do you follow my visitors around?", body: "No. Detailed visitor numbers only run on the plans that include them, and only for visitors who said yes. We don't sell anybody's information." },
];

export const notForYou = [
  "You want to move every block and pick every font yourself. A website builder you run on your own will make you happier.",
  "You want to pay once and never again. We look after your site every month, and that is what the monthly plan is for.",
  "You need special software from the first day, or have many locations and a large team. Talk to us first, and we tell you plainly what we can do.",
];
