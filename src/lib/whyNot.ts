// The database says no with a reason ("Move the assigned products before deleting this category."). A page that only says "could not be saved, try again" sends people round in circles.
// Known reasons come out in plain words, everything else keeps the page's own sentence, and raw database text never reaches the screen.
const reasons: [RegExp, string | ((found: RegExpMatchArray) => string)][] = [
  [/plan change request is already awaiting/i, "You already asked for a plan change and we are looking at it. Nothing more to do for now."],
  [/that is already the current plan/i, "That is the plan you already have."],
  [/request of this type is already active/i, "You already asked for this and it is still open. We will get back to you on that one."],
  [/website setup review is already pending/i, "We already have your setup and are looking at it. You can change things once we answered."],
  [/plan cannot be changed from the setup form/i, "Your plan can't be changed from this form. Ask for a plan change in Settings."],
  [/no targeted information request is active/i, "We are not waiting for this answer any more. Reload the page to see what is next."],
  [/move the assigned products before/i, "This category still has products in it. Move them to another category first, then delete it."],
  [/category cannot be its own parent/i, "A category can't sit inside itself. Pick another one."],
  [/name must include letters or numbers/i, "Use at least one letter from a to z or a number in the name."],
  [/monthly commerce (product|image) limit reached \((\d+)\)/i, (found) => `Your plan allows ${found[2]} new ${found[1] === "image" ? "photos" : "products"} a month and you have reached that. You can still change what you have, and add more next month.`],
  [/can have up to (\d+) images/i, (found) => `A product can have up to ${found[1]} photos. Remove one first.`],
  [/reservation was already released/i, "This order was let go before the payment was confirmed, so its items may be sold already. Check your stock and talk to the customer first."],
  [/you have (\d+) active locations but this plan would only allow (\d+)/i, (found) => `You have ${found[1]} open locations and without the add-on your plan covers ${found[2]}. Close a location first, then cancel the add-on.`],
  [/choose a non-primary location/i, "This is your main location, so it can't be closed here. Message us and we will make another one the main one."],
  [/location is already closed/i, "This location is already closed. Reload the page to see it."],
  [/maximum self-serve locations|location limit reached/i, "Your plan has no room for another location. Add the location add-on on this page if you see it, or message us."],
  [/location add-ons are available on/i, "The location add-on comes with the Growth and Intelligence plans. Starter covers one location, Enterprise already covers many."],
  [/location name, city, and state/i, "Fill in the name, the city and the state."],
  [/postal code is too long/i, "That zip code is too long. Please check it."],
  [/phone number contains unsupported/i, "Please check the phone number. Use only numbers, spaces, brackets, + and -."],
  [/email address is invalid/i, "That email address does not look right. Please check it."],
  [/supports at most (\d+) services/i, (found) => `A location can list up to ${found[1]} services.`],
  [/archived leads cannot be changed/i, "This lead is archived, so it can't be changed any more."],
  [/enter a valid domain like/i, "Type the domain like example.com, without https:// and without anything behind it."],
  [/confirm that you own or control this domain/i, "Tick the box that says the domain is yours first."],
  [/lifecycle does not allow/i, "This opens once your account is approved and your plan is paid. If it was open before, or you already paid, message us and we will sort it out."],
];

export function whyNot(problem: { message?: string } | null | undefined, otherwise: string): string {
  const message = problem?.message ?? "";
  for (const [pattern, words] of reasons) { const found = message.match(pattern); if (found) return typeof words === "string" ? words : words(found); }
  return otherwise;
}
