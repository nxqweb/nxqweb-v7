// What a store owner needs to act on, in plain words, for the Commerce dashboard. Email alerts need a verified sending domain, so until
// then the dashboard itself must show "you have orders waiting". The counting (practice orders never count) is in orderPages.ts.
export type OrderAttention = { awaitingPayment: number; toShip: number; total: number };

export function orderAttentionMessage(attention: OrderAttention): string {
  const parts: string[] = [];
  if (attention.awaitingPayment > 0) parts.push(`${attention.awaitingPayment} ${attention.awaitingPayment === 1 ? "order is" : "orders are"} waiting for you to confirm payment`);
  if (attention.toShip > 0) parts.push(`${attention.toShip} paid ${attention.toShip === 1 ? "order is" : "orders are"} ready to ship`);
  return parts.length ? `${parts.join(" and ")}.` : "No orders are waiting for you right now.";
}
