// The real outside world for core.ts: settings, database calls and the call to Stripe. Shared by the three functions in this folder.
import { createClient } from "npm:@supabase/supabase-js@2";
import { websitesOnFile } from "./core.ts";
import type { AccountRow, CardOrder, Config, Deps, RefundRow } from "./core.ts";
import { serverKey } from "../database-keys.ts";

const STRIPE_TIMEOUT_MS = 20_000;
export const on = (name: string) => Deno.env.get(name)?.trim().toLowerCase() === "true";
export function secret(name: string) {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new Error(`Missing protected secret: ${name}`);
  return value;
}
// Off unless this is "true". Live money needs a second switch.
export const switchedOn = () => on("STORE_CARD_PAYMENTS_ENABLED");
export const config = (): Config => ({ secretKey: secret("STORE_CARD_STRIPE_SECRET_KEY"), liveAllowed: on("STORE_CARD_LIVE_MODE_ENABLED"), siteUrl: secret("NXQ_CHECKOUT_RETURN_BASE_URL") });
export const adminClient = () => createClient(secret("SUPABASE_URL"), serverKey(), { auth: { persistSession: false } });
type Admin = ReturnType<typeof adminClient>;

export function realDeps(admin: Admin): Deps {
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await admin.rpc(name, args);
    if (result.error) throw new Error("database call failed");
    return result.data as unknown;
  };
  // Two database functions arrive with migration 328. Until it is applied these messages change nothing, as before, instead of failing.
  const callIfThere = async (name: string, args: Record<string, unknown>) => {
    const result = await admin.rpc(name, args);
    if (result.error?.code === "PGRST202") return { ok: true };
    if (result.error) throw new Error("database call failed");
    return result.data as unknown;
  };
  return {
    async createOrder({ slug, items, customer, live }) {
      const result = await admin.rpc("store_card_order_create", { store_slug_value: slug, items_payload: items, customer_payload: customer, livemode_value: live });
      // P0001 is our own "raise exception" with words written for people. Any other database error stays private.
      if (result.error) { if (result.error.code === "P0001") return { ok: false as const, message: String(result.error.message).slice(0, 300) }; throw new Error("database call failed"); }
      return { ok: true as const, order: result.data as CardOrder };
    },
    async websites(slug) {
      const store = await admin.from("commerce_storefronts").select("client_id").eq("store_slug", slug).maybeSingle();
      if (store.error) throw new Error("database call failed");
      if (!store.data) return [];
      const sites = await admin.from("project_deployment_configs").select("production_url,github_repo").eq("client_id", store.data.client_id).not("production_url", "is", null).limit(20);
      if (sites.error) throw new Error("database call failed");
      return websitesOnFile(sites.data);
    },
    sessionOpened: async (paymentId, sessionId) => await call("store_card_session_opened", { payment_uuid: paymentId, session_value: sessionId }) === true,
    paid: async (session, accountId) => await call("store_card_paid", {
      payment_uuid: session.paymentId || null, session_value: session.sessionId, account_value: accountId, intent_value: session.intentId,
      amount_value: session.amountMinor, currency_value: session.currency, livemode_value: session.livemode,
    }) as { ok: boolean },
    closed: async ({ paymentId, sessionId, accountId, outcome }) => await call("store_card_closed", { payment_uuid: paymentId, session_value: sessionId, account_value: accountId, outcome_value: outcome }) as { ok: boolean },
    lookup: async (slug, sessionId) => await call("store_card_lookup", { store_slug_value: slug, session_value: sessionId }) as CardOrder | null,
    account: async (clientId) => await call("store_card_account", { client_uuid: clientId }) as AccountRow | null,
    saveAccount: async (clientId, accountId, live) => await call("store_card_account_save", { client_uuid: clientId, account_value: accountId, livemode_value: live }) as AccountRow,
    accountStatus: async (accountId, status) => { await call("store_card_account_status", { account_value: accountId, status_value: status }); },
    switchCards: async (clientId, value) => await call("store_card_switch", { client_uuid: clientId, on_value: value }) as AccountRow,
    refundStart: async (clientId, orderId) => await call("store_card_refund_start", { client_uuid: clientId, order_uuid: orderId }) as RefundRow | null,
    refunded: async (accountId, intentId, total) => await call("store_card_refunded", { account_value: accountId, intent_value: intentId, total_refunded_value: total }) as { ok: boolean },
    refundTotal: async (accountId, intentId, total) => await callIfThere("store_card_refund_total", { account_value: accountId, intent_value: intentId, total_refunded_value: total }) as { ok: boolean },
    disputeClosed: async (accountId, intentId, lost, amount) => await callIfThere("store_card_dispute_closed", { account_value: accountId, intent_value: intentId, lost_value: lost, amount_value: amount }) as { ok: boolean },
    problem: async (accountId, intentId, problem) => await call("store_card_problem", { account_value: accountId, intent_value: intentId, problem_value: problem }) as { ok: boolean },
    async send(request) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), STRIPE_TIMEOUT_MS);
      try {
        const result = await fetch(request.url, { method: request.method, headers: request.headers, body: request.body, signal: controller.signal });
        return { status: result.status, text: (await result.text()).slice(0, 200_000) };
      } finally { clearTimeout(timer); }
    },
    nowSeconds: () => Math.floor(Date.now() / 1000),
  };
}

// Browser callers: https pages only, and answers are never cached.
export function cors(req: Request): Record<string, string> {
  let origin = "";
  const given = (req.headers.get("origin") || "").trim();
  try { const url = new URL(given); if (url.protocol === "https:" && url.origin === given) origin = given; } catch { /* no origin */ }
  return {
    "Access-Control-Allow-Origin": origin || "https://invalid.local", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS", "Cache-Control": "no-store", "Content-Type": "application/json", Vary: "Origin",
  };
}
// Refusals are normal answers (200 with ok:false), so the page can read the reason. Only "off" and "broken" use error codes.
export const reply = (req: Request, body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors(req) });
export async function readBody(req: Request, max: number): Promise<Record<string, unknown> | null> {
  const text = await req.text();
  if (text.length > max) return null;
  try { const body = JSON.parse(text); return body && typeof body === "object" && !Array.isArray(body) ? body : null; } catch { return null; }
}
