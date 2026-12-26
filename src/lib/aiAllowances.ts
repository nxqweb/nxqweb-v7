// The owner's settings for how much AI each plan includes (owner_get_ai_allowances / owner_save_ai_allowances, draft 54). Pure functions; the database checks everything again.
export type PlanAllowance = { tier: string; name: string; price: number | null; first: string; month: string }; // what the owner types, in dollars
export type AllowanceForm = { plans: PlanAllowance[]; packPrice: number; packCost: string };

export const MAX_SHARE = 0.3; // never more than this part of what a client pays; the database holds the same line
const dollars = (cents: unknown) => (typeof cents === "number" && Number.isFinite(cents) ? String(cents / 100) : "");
export function centsFrom(typed: string): number | null | "wrong" {
  const text = typed.trim().replace(/^\$/, "");
  if (!text) return null;
  return /^\d{1,4}(\.\d{1,2})?$/.test(text) ? Math.round(Number(text) * 100) : "wrong";
}

export function readAllowances(raw: unknown): AllowanceForm | null {
  const root = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const plans = (Array.isArray(root.plans) ? root.plans : []).filter((p): p is Record<string, unknown> => Boolean(p && typeof p === "object" && typeof (p as Record<string, unknown>).tier === "string"));
  if (!plans.length || typeof root.pack_price_cents !== "number") return null;
  return {
    plans: plans.map((p) => ({ tier: String(p.tier), name: String(p.name || p.tier), price: p.price === null || p.price === undefined || !Number.isFinite(Number(p.price)) ? null : Number(p.price), first: dollars(p.first_month_cents), month: dollars(p.monthly_cents) })),
    packPrice: root.pack_price_cents / 100, packCost: dollars(root.pack_usable_cents),
  };
}

// The share of the price that is left after the AI, in whole percent, or null while there is nothing to work out.
export function keptPercent(price: number | null, typed: string): number | null {
  const cents = centsFrom(typed);
  return price && typeof cents === "number" ? Math.floor(100 - cents / price) : null;
}

export function checkAllowances(form: AllowanceForm): { ok: false; error: string } | { ok: true; plans: { tier: string; first_month_cents: number | null; monthly_cents: number | null }[]; packUsableCents: number } {
  const plans = [];
  for (const plan of form.plans) {
    const first = centsFrom(plan.first); const month = centsFrom(plan.month);
    if (first === "wrong" || month === "wrong") return { ok: false, error: `${plan.name}: type an amount in dollars, like 5 or 7.50.` };
    if ((first === null) !== (month === null)) return { ok: false, error: `${plan.name}: fill in both amounts, or leave both empty.` };
    if (first !== null && month !== null && first < month) return { ok: false, error: `${plan.name}: the first month cannot be lower than the other months.` };
    if (first !== null && plan.price !== null && first > plan.price * 100 * MAX_SHARE) return { ok: false, error: `${plan.name}: that would leave you less than 70% of the price.` };
    plans.push({ tier: plan.tier, first_month_cents: first, monthly_cents: month });
  }
  const pack = centsFrom(form.packCost);
  if (typeof pack !== "number" || pack < 1 || pack > form.packPrice * 100 * MAX_SHARE) return { ok: false, error: "Extra AI: type how much of it goes to the AI, at most 30% of its price." };
  return { ok: true, plans, packUsableCents: pack };
}
