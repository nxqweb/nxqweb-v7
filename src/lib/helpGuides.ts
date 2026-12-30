// The Help page (/client/help): which topic each prepared answer belongs to, and the steps for the jobs people do most. The answers themselves live in
// supabase/functions/_shared/help-answers.ts, so the Help window and this page can never say two different things.
// In a step, **words** are a button or a field exactly as it is written on the screen, and [words](/client/page) is a link. scripts/test-help-page.mjs looks every one of them
// up in the pages the step is about: rename a button and the test fails until the step is changed too.
import type { FaqEntry } from "../../supabase/functions/_shared/help-answers.ts";
import { fitsClient, type PortalTab, type PortalTabKey } from "./portalTabs.ts";

export type HelpTopic = { id: string; title: string; hint: string; tab?: PortalTabKey; answers: string[] };

export const helpTopics: HelpTopic[] = [
  { id: "start", title: "Getting started", hint: "The first days, and where things are", answers: ["timing", "files", "find", "app", "person", "problem"] },
  { id: "website", title: "Your website", hint: "Changes, your own address, and who visits", tab: "website", answers: ["change", "redesign", "domain", "leads", "analytics", "reports", "locations", "security"] },
  { id: "store", title: "Your products and your store", hint: "Add products, show them, open the doors", tab: "store", answers: ["add-product", "photos", "import-products", "edit-product", "hide-product", "stock", "categories", "store-setup", "preview-store", "open-store", "store-link", "custom-orders"] },
  { id: "orders", title: "Orders and getting paid", hint: "From the first order to the refund", tab: "store", answers: ["payment", "email-orders", "orders", "shipping", "card-refund", "tax"] },
  { id: "booking", title: "Bookings", hint: "Your services, your hours, your appointments", tab: "booking", answers: ["booking-setup", "hours", "confirm-booking"] },
  { id: "found", title: "Getting more customers", hint: "Google, reviews and friends", answers: ["seo", "reviews", "rewards"] },
  { id: "plan", title: "Your plan and payments to us", hint: "What it costs, paying, changing, leaving", answers: ["plans", "pay-plan", "billing", "cancel"] },
  { id: "account", title: "Login, emails and your data", hint: "Stay safe, stay in charge", answers: ["login", "two-step", "change-email", "contact-details", "staff", "notifications", "data-copy", "privacy"] },
];
// Only for the chat: nobody looks these up on a page.
export const chatOnly = ["who", "hello"];

export const helpSteps: Record<string, string[]> = {
  files: ["Open [Files](/client/files) and choose a file under **Upload files**.", "Press **Upload file**. The safety check takes a minute or two.", "The file then shows in the list, where you can **Open** or **Download** it."],
  change: ["Open [Changes](/client/business/changes) and go to **New request**.", "Give it a short **Title**, and say in **Description** what should change and on which page.", "A new phone number or email has a box of its own.", "Press **Submit change request**. You follow it under **Request history** on the same page."],
  redesign: ["On [Changes](/client/business/changes), press **Redesign my website**.", "Say **What would you like to change?** The rest of the questions help us, but you can leave them empty.", "Press **Send redesign request**. Nothing on your website changes before somebody has looked at it."],
  domain: ["Open [Domain](/client/domain) and type your address under **Connect a domain you own**, and where you bought it. Press **Connect my domain**.", "After a few minutes the same page shows the **Exact Terium Web instructions**: a type, a name and a value.", "Log in where you bought the address and enter exactly those. Leave everything about your email the way it is.", "Come back and press the button that ends in **check again**. It can take some hours before the whole internet knows. The page says when it is done."],
  leads: ["Open [Leads](/client/business/leads). The newest is on top.", "Press **Call**, or write to the email address you see there.", "Pick the right status in the list next to it, so you know who still waits. Under **View** you can look at **All leads**."],
  locations: ["Open [Locations](/client/business/locations). At the top you see how many your plan includes.", "Under **Add a location**, fill in the **Location name**, the city and how to reach that place.", "Press **Add location**."],
  "add-product": ["Open [Products](/client/commerce/products). Type the **Product name** and the **Base price**.", "Under **On hand**, type how many you have. At 0 it shows as sold out.", "Press **Save product draft**. Nobody else can see it yet.", "On [Photos](/client/commerce/images), press **Upload photos** at your product.", "On [Live store](/client/commerce/live), press **Make visible** next to it. Now shoppers see it."],
  photos: ["Open [Photos](/client/commerce/images) and find your product.", "Press **Upload photos** and pick up to 8 pictures.", "The first one is the main photo. Change the order with **Move up** and **Move down**, or press **Remove** to take one away."],
  "import-products": ["Save your list as an Excel or CSV file. No list yet? **Download an example sheet** on [this page](/client/commerce/import) shows how it can look.", "Choose the file. You then see what we made of every line, and you can say which column is what if we got it wrong.", "Press the button that starts with **Bring in**. Everything comes in as a private draft.", "Add photos, then show the products on [Live store](/client/commerce/live)."],
  "edit-product": ["Open [Products](/client/commerce/products) and scroll to **Your products**.", "Press **Edit product** and change the price.", "For a sale, put the old price in **Compare-at price**. Shoppers see both.", "Press **Save changes**."],
  "hide-product": ["Open [Live store](/client/commerce/live) and scroll to **Product visibility**.", "Press **Hide product** next to it. **Make visible** brings it back.", "**Hide all** and **Make all visible** do the whole list at once."],
  stock: ["Open [Products](/client/commerce/products) and press **Edit product**.", "Change **On hand** to the number you have now.", "Press **Save changes**."],
  categories: ["Open [Categories](/client/commerce/categories), type a **Category name** and press **Save category**.", "Open [Catalog](/client/commerce/catalog), pick the **Product** and its **Category**, and press **Save category** there.", "Do that for each product. A product has one category."],
  "open-store": ["Open [Live store](/client/commerce/live). Under **How do customers order?** pick one way and press **Save ordering choice**.", "Taking orders online? Set up how you get paid first, see \"How do customers pay me?\".", "Press **Make visible** at the products you want to sell.", "Press **Open storefront**. With orders by email the button says **Open my store**.", "**Close store** on the same page closes it again, any time."],
  "store-link": ["Open [Live store](/client/commerce/live). Your address is there once the store is open.", "Press **Copy store link** and paste it where your customers are.", "**Show QR code** gives you a picture to print, for example on a card or a window."],
  "custom-orders": ["Open [Customer requests](/client/commerce/requests) and press **Edit settings**.", "Tick **Enable customer requests** and press **Save request settings**.", "New ones show up under **Submitted requests**. Set the status there as you go."],
  payment: ["By card: on [Live store](/client/commerce/live), find **Take card payments** and press **Connect Stripe**. Your business and bank details are typed on Stripe's own page, never here.", "Back on the same page, switch it on. Paid orders mark themselves as paid.", "With a link instead: paste your PayPal, Venmo or Stripe link under **Store and payment handoff** and save it. When an order comes in, check that the money is there, then press **Confirm payment received** on [Orders](/client/commerce/orders)."],
  "email-orders": ["On [Live store](/client/commerce/live), type your **Contact email** under **About and contact** and press **Save About and contact**.", "Under **How do customers order?** pick **By email**.", "Press **Save ordering choice**. Is your store still closed? Then press **Open my store**."],
  orders: ["Open [Orders](/client/commerce/orders). Search by name, or pick **Waiting for payment** under **Show**.", "Is the money there? Press **Confirm payment received**. Card orders do this by themselves.", "Press **Open order details** for the address and the items, and **Print packing slip** if you want one.", "Change the **Fulfillment status**, add a **Tracking number** if you have one, and press **Save order update**."],
  shipping: ["Open [Live store](/client/commerce/live) and scroll to **Shipping fee**.", "Pick **One flat fee per order** and type the amount.", "If you like, fill in **Free shipping on orders over**, or tick **Customers can pick up their order instead**.", "Press **Save shipping**."],
  "card-refund": ["Open [Orders](/client/commerce/orders), find the order and press **Open order details**.", "Was it paid by card on your store? Leave the amount empty for everything, or type a part of it, and press **Refund**.", "Was it Venmo, PayPal or a payment link? Send the money back there first, then change the **Fulfillment status** and press **Save order update**."],
  "booking-setup": ["Open [Booking](/client/booking). Under **Services**, type a **New service name** and how long it takes, and press **Add service**.", "Under **Opening hours**, tick the days you work, set the times and press **Save opening hours**.", "Press **Turn page on**, then **Copy link** and share it."],
  hours: ["Open [Booking](/client/booking) and scroll to **Opening hours**.", "Tick or untick a day and set its times. **Add a break** keeps your lunch free.", "Press **Save opening hours**. Appointments you already confirmed stay as they are."],
  "confirm-booking": ["Open [Booking](/client/booking). New requests are under **Requests**.", "Press **Confirm this time**, or **Decline** if it does not work.", "A confirmed appointment has **Move** and **Cancel appointment**. Afterwards you can say **They came** or **Did not come**."],
  reviews: ["Open [Reviews](/client/reviews) and paste the link Google gives you under **Review link**.", "Press **Save and make my card**.", "Press **Print the card** for on the counter, or **Copy text message** to send it."],
  "pay-plan": ["Wait a few minutes and load your [start page](/client) again.", "Still not on? Press **I have paid: switch my plan on**. A person checks it."],
  cancel: ["Open [Billing](/client/billing) and scroll down to **Cancel my plan**.", "Press **I want to cancel my plan**. You may say why, but you do not have to.", "Press **Send cancellation request**. We answer in your messages. Nothing changes before that."],
  "two-step": ["Get an authenticator app on your phone. Google Authenticator is free, and the Passwords app on a newer iPhone can do it too.", "Open [Settings](/client/settings), go to **Two-step login** and press **Set up two-step login**.", "Scan the picture with the app, type the six numbers it shows and press **Turn it on**.", "Add a second device as well, so a lost phone does not lock you out."],
  "change-email": ["Open [Settings](/client/settings) and type your **New email address** and your **Current password**.", "Press **Change email**.", "Open the message we send and press the link in it. Until then your old address keeps working."],
  notifications: ["Open [Notifications](/client/notifications) and switch on or off what you want.", "Press **Save preferences**."],
  "data-copy": ["Open [Security and privacy](/client/security-privacy) and press **Get a copy of my data**.", "When it is ready, press **Download to read** for a page you can open and print.", "**Download for another program** is the same data as a file for a computer."],
  rewards: ["Open [Rewards](/client/rewards) and find **Your invite link**.", "Press **Copy link** and send it to somebody with a business."],
};

export type HelpGroup = { topic: HelpTopic; entries: FaqEntry[] };

/** The topics for this client: nothing about a store for somebody without one. An answer that links to a page the client does not have is left out too. */
export function helpFor(entries: FaqEntry[], tabs: PortalTab[]): HelpGroup[] {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  return helpTopics
    .filter((topic) => !topic.tab || tabs.some((tab) => tab.key === topic.tab))
    .map((topic) => ({ topic, entries: topic.answers.flatMap((id) => { const entry = byId.get(id); return entry && (!entry.link?.href.startsWith("/client/") || fitsClient(entry.link.href, tabs)) ? [entry] : []; }) }))
    .filter((group) => group.entries.length > 0);
}

const plain = (text: string) => ` ${text.toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").trim()} `;
const small = new Set("a an and are at can do does for from get have how i in is it me my of on or the there to what when where who will with you your".split(" "));

/** Every word that was typed has to fit somewhere, the start of a word is enough. The question counts most, then the words people use for it, then the text. */
export function searchHelp(groups: HelpGroup[], typed: string): FaqEntry[] {
  const all = plain(typed).trim().split(" ").filter(Boolean);
  const words = all.filter((word) => !small.has(word));
  const wanted = words.length ? words : all;
  if (!wanted.length || wanted.join("").length < 2) return [];
  const seen = new Set<string>();
  return groups.flatMap((group) => group.entries).filter((entry) => !seen.has(entry.id) && seen.add(entry.id))
    .map((entry) => {
      const [title, keys, text] = [plain(entry.title), plain(entry.keywords.join(" ")), plain(`${entry.answer} ${(helpSteps[entry.id] ?? []).map(stepText).join(" ")}`)];
      let score = 0;
      for (const word of wanted) {
        const stem = word.length > 4 ? word.replace(/(ies|es|s|ing)$/, "") : word;
        const best = [title, keys, text].findIndex((where) => where.includes(` ${stem}`));
        if (best < 0) return { entry, score: 0 };
        score += [5, 3, 1][best];
      }
      return { entry, score };
    })
    .filter((one) => one.score > 0).sort((a, b) => b.score - a.score).slice(0, 12).map((one) => one.entry);
}

export type StepPart = { kind: "text" | "label"; text: string } | { kind: "link"; text: string; href: string };
export function stepParts(step: string): StepPart[] {
  return step.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/).filter(Boolean).map((part): StepPart => {
    const link = /^\[([^\]]+)\]\((\/client[^)]*)\)$/.exec(part);
    if (link) return { kind: "link", text: link[1], href: link[2] };
    return part.startsWith("**") ? { kind: "label", text: part.slice(2, -2) } : { kind: "text", text: part };
  });
}
export const stepText = (step: string): string => stepParts(step).map((part) => part.text).join("");
