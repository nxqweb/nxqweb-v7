// The steps an order can take next, so the list only offers what the database accepts (update_my_commerce_order). The saved step itself is always in the list:
// it is how a tracking number or a note is saved without moving the order.
type StepOrder = { fulfillment_status: string; payment_status: string; is_test: boolean };

const after: Record<string, string[]> = {
  new: ["processing", "cancelled"],
  processing: ["ready_for_pickup", "shipped", "cancelled"],
  ready_for_pickup: ["delivered", "cancelled"],
  shipped: ["delivered"],
  delivered: ["refunded"],
  cancelled: [],
  refunded: [],
};

// Paid outside the store and cancelled: the money still has to go back by hand. A card order has its own Refund button.
export const owesMoneyBack = (order: StepOrder, card: boolean): boolean => !card && !order.is_test && order.fulfillment_status === "cancelled" && order.payment_status === "paid";

// `byHand`: the customer pays outside the store, so nothing moves before the client confirmed the money.
export function orderSteps(order: StepOrder, { card, byHand, maySeeMoney }: { card: boolean; byHand: boolean; maySeeMoney: boolean }): string[] {
  const now = order.fulfillment_status;
  let next = after[now] ?? [];
  if (owesMoneyBack(order, card)) next = ["refunded"];
  if (byHand && !order.is_test && order.payment_status !== "paid") next = next.filter((step) => step === "cancelled");
  if (card || !maySeeMoney) next = next.filter((step) => step !== "refunded"); // card money goes back with the Refund button, which also sets the step
  return [now, ...next];
}

// What the database says when it refuses a step. Its own sentences for card orders are written for people and stay as they are.
const asWritten = [/^Use the Refund button/, /^This order is paid\. Refund it/, /^The customer is on the card page/, /^This order is not paid yet/];
export function orderUpdateError(message: string): string {
  if (asWritten.some((rule) => rule.test(message))) return message;
  if (/^Inventory conflict/.test(message)) return "Your stock count is lower than what this order needs, so nothing was changed. Correct the number on the Inventory page, then try again.";
  if (/^Confirm the direct payment/.test(message)) return "This order is not paid yet. Press \"Confirm payment received\" first.";
  return "Order could not be updated. The previous fulfillment state was left unchanged.";
}
