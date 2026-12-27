import { ClientCancelRequest } from "../components/ClientCancelRequest";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, CheckCircle2, Clock3, MessageCircle, Snowflake } from "lucide-react";
import { appConfig } from "../lib/appConfig";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";
import { OneTimeAmounts } from "../components/OneTimeAmounts";
import { PaymentReceipts } from "../components/PaymentReceipts";
import { PlanPayCard } from "../components/PlanPayCard";
import { payCardFor } from "../lib/accountView";
import { longDay } from "../lib/paymentDates";
import { paymentRequestMessage } from "../lib/planPayment";
import { formatUsd as formatMoney } from "../lib/format";

type ClientBillingRow = {
  business_name: string;
  billing_status: string;
  billing_provider: string | null;
  billing_due_at: string | null;
  billing_overdue_since: string | null;
  billing_frozen_at: string | null;
  monthly_price: number;
};

type LocationAddonSummary = {
  enabled_addon_units: number;
  unit_price_cents: number;
  base_price_cents: number;
  addon_amount_cents: number;
  internal_total_cents: number;
};

function formatCentsMoney(cents: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format((cents || 0) / 100);
}

function formatDate(value: string | null) {
  if (!value) return "Not set";
  return new Date(value).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

export function ClientBillingStatus() {
  const [client, setClient] = useState<ClientBillingRow | null>(null);
  const [addonSummary, setAddonSummary] = useState<LocationAddonSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function loadBilling() {
    setLoading(true);
    setError("");

    if (!isSupabaseConfigured || !supabase) {
      setError("Billing status is temporarily unavailable.");
      setLoading(false);
      return;
    }

    const sessionResult = await supabase.auth.getSession();
    const session = sessionResult.data.session;

    if (!session) {
      window.location.replace("/portal/login");
      return;
    }

    const result = await supabase
      .from("clients")
      .select(
        "business_name, billing_status, billing_provider, billing_due_at, billing_overdue_since, billing_frozen_at, monthly_price"
      )
      .eq("auth_user_id", session.user.id)
      .maybeSingle();

    if (result.error || !result.data) {
      setError("Billing status could not be loaded right now.");
      setLoading(false);
      return;
    }

    setClient(result.data as ClientBillingRow);

    const locationsResult = await supabase.rpc("current_client_locations");
    if (!locationsResult.error && locationsResult.data) {
      const data = locationsResult.data as LocationAddonSummary;
      setAddonSummary({
        enabled_addon_units: data.enabled_addon_units,
        unit_price_cents: data.unit_price_cents,
        base_price_cents: data.base_price_cents,
        addon_amount_cents: data.addon_amount_cents,
        internal_total_cents: data.internal_total_cents,
      });
    }

    setLoading(false);
  }

  useEffect(() => {
    void loadBilling();
  }, []);

  async function send(message: string) {
    if (!supabase) return false;
    return !(await supabase.rpc("send_client_portal_message", { message_text: message })).error;
  }
  const askForPaymentLink = () => send(paymentRequestMessage());

  const state = useMemo(() => {
    const status = client?.billing_status || "not_configured";

    if (status === "frozen") {
      return {
        tone: "danger",
        icon: <Snowflake size={22} />,
        title: "Website service paused",
        body: "Your website service is paused because billing still needs to be resolved. You can still sign in, review your account, and contact support. New website work and launch actions stay paused until payment is recorded.",
      };
    }

    if (status === "freeze_review") {
      return {
        tone: "warning",
        icon: <Clock3 size={22} />,
        title: "Your payment is very late",
        body: "The 14 extra days are over and a person at Terium looks at your account now. Your website has not been frozen automatically. Please write to us as soon as you can.",
      };
    }

    if (status === "past_due") {
      return {
        tone: "warning",
        icon: <Clock3 size={22} />,
        title: "Payment is past due",
        body: "You have 14 extra days to pay. Your website stays on in that time. After that a person at Terium looks at your account.",
      };
    }

    if (status === "active") {
      return {
        tone: "success",
        icon: <CheckCircle2 size={22} />,
        title: "Billing is active",
        body: client?.billing_due_at ? `Your next payment is on ${longDay(client.billing_due_at)}.` : "Nothing to do right now.",
      };
    }

    if (status === "cancelled") {
      return {
        tone: "warning",
        icon: <Clock3 size={22} />,
        title: "Your plan is cancelled",
        body: "You are not billed any more, and your site takes no new orders, requests or inquiries. If this is a mistake or you want to come back, contact support and we will switch it on again.",
      };
    }

    return {
      tone: "info",
      icon: <Clock3 size={22} />,
      title: "Your plan is not active yet",
      body: "Your plan switches on when your first payment arrives. If you have already paid, press \"I have paid\" and a person will check it.",
    };
  }, [client]);

  const pay = payCardFor({ billingStatus: client?.billing_status ?? "", cancelledAt: null, dueAt: client?.billing_due_at ?? null });

  return (
    <main className="nxq-page">
      <section className="portal-shell">
        <div className="panel-title panel-title-row">
          <div className="panel-title">
            <Clock3 size={22} />
            <div>
              <h1>Billing</h1>
              <p className="subtle">Your plan, what you paid, and when the next payment is.</p>
            </div>
          </div>

          <a className="icon-btn" href="/client"><ArrowLeft size={16} /> Client portal</a>
        </div>

        {error ? <div className="notice-card error" role="alert">{error}</div> : null}
        {loading ? <div className="empty-state" role="status">Loading billing status...</div> : null}

        {!loading && client ? (
          <>
            <section className={`notice-card portal-decision-notice ${state.tone}`}>
              <div className="panel-title">
                {state.icon}
                <div>
                  <strong>{state.title}</strong>
                  <p>{state.body}</p>
                </div>
              </div>
            </section>

            {pay.show ? <PlanPayCard askMessage={paymentRequestMessage()} firstPayment={pay.first} price={Number(client.monthly_price) || 0} send={send} /> : null}
            <OneTimeAmounts onAskForLink={askForPaymentLink} />

            <PaymentReceipts businessName={client.business_name} />

            <section className="panel panel-wide">
              <h2>{client.business_name}</h2>
              <div className="settings-grid">
                <article className="settings-card">
                  <span>Your plan is</span>
                  <strong>{({ active: "On", past_due: "Payment late", freeze_review: "Payment late", frozen: "On hold", cancelled: "Cancelled" } as Record<string, string>)[client.billing_status] ?? "Not on yet"}</strong>
                  <p>{client.billing_status === "active" ? "Everything is paid." : client.billing_status === "cancelled" ? "You are not billed any more." : "It goes on when your payment arrives."}</p>
                </article>
                <article className="settings-card">
                  <span>Monthly price</span>
                  <strong>{formatMoney(Number(client.monthly_price || 0))}</strong>
                  <p>Sales tax can come on top. Your receipts show it.</p>
                </article>
                {client.billing_overdue_since && ["past_due", "freeze_review", "frozen"].includes(client.billing_status) ? (
                  <article className="settings-card">
                    <span>Payment late since</span>
                    <strong>{formatDate(client.billing_overdue_since)}</strong>
                    <p>Pay above, or write to us if something is wrong. A person looks before anything is switched off.</p>
                  </article>
                ) : null}
                {client.billing_frozen_at && client.billing_status === "frozen" ? (
                  <article className="settings-card">
                    <span>On hold since</span>
                    <strong>{formatDate(client.billing_frozen_at)}</strong>
                    <p>It is switched on again when your payment arrives.</p>
                  </article>
                ) : null}
                <article className="settings-card">
                  <span>Next payment</span>
                  <strong>{client.billing_status === "cancelled" ? "None" : client.billing_due_at ? longDay(client.billing_due_at) : "Not set"}</strong>
                  <p>{client.billing_status === "cancelled" ? "Nothing more is due." : "Moves on by itself each time a payment arrives."}</p>
                </article>
              </div>
            </section>

            {addonSummary && addonSummary.enabled_addon_units > 0 ? (
              <section className="panel panel-wide">
                <h2>Location add-ons</h2>
                <p className="subtle">
                  {addonSummary.enabled_addon_units} extra location{addonSummary.enabled_addon_units === 1 ? "" : "s"} at {formatCentsMoney(addonSummary.unit_price_cents)}/mo each.
                </p>
                <div className="settings-grid">
                  <article className="settings-card">
                    <span>Base plan</span>
                    <strong>{formatCentsMoney(addonSummary.base_price_cents)}</strong>
                    <p>Your current monthly plan amount.</p>
                  </article>
                  <article className="settings-card">
                    <span>Location add-ons</span>
                    <strong>{formatCentsMoney(addonSummary.addon_amount_cents)}</strong>
                    <p>Not yet part of your billed amount.</p>
                  </article>
                  <article className="settings-card">
                    <span>Internal total</span>
                    <strong>{formatCentsMoney(addonSummary.internal_total_cents)}</strong>
                    <p>For your reference only.</p>
                  </article>
                </div>
                <p className="subtle">
                  This add-on amount is not yet part of your billed amount. While Terium billing is off, nothing here is charged. It will only be added to your actual bill once Terium turns on live billing, as a separate, reviewed step.
                </p>
              </section>
            ) : null}

            {["active", "past_due", "freeze_review"].includes(client.billing_status) ? <ClientCancelRequest /> : null}

            <section className="panel panel-wide">
              <div className="panel-title">
                <MessageCircle size={20} />
                <div>
                  <h2>Need help?</h2>
                  <p className="subtle">Ask the assistant in the Client Portal or email {appConfig.supportEmail}.</p>
                </div>
              </div>
              <a className="wide-btn" href="/client">Open Client Portal support</a>
            </section>
          </>
        ) : null}
      </section>
    </main>
  );
}
