// Email recipient resolution and email-copy creation for notifications. Pure logic: every database call goes through an injected store, so this runs
// the same in the Edge function and in the Node tests.
//
// Why this exists: the notification sender (dispatch-notifications -> notification-provider-adapter -> Resend) needs the recipient's email address on every
// email-channel delivery, but nothing ever filled `recipient_reference`, and almost every notification is created in-app only. This module (1) turns a chosen,
// conservative set of in-app notifications into email copies with the address filled in, and (2) resolves the address for email rows that have none (digests).
//
// Hard rules kept here: nothing is emailed unless the owner switched it on (NXQ_EMAIL_NOTIFICATIONS_ENABLED=true); never for QA-only clients; an address must look
// like a real address; preferences (email off, quiet hours, digests) are still applied afterwards by notification_delivery_decision before anything is sent.

export type DeliveryRow = {
  id: string;
  client_id: string | null;
  project_id?: string | null;
  channel: string;
  recipient_kind: string;
  recipient_reference?: string | null;
  template_key: string;
  subject: string | null;
  body: string;
  priority: string;
  metadata?: Record<string, unknown> | null;
};

export type ClientContact = { contact_email: string | null; qa_only: boolean | null; status: string | null };

export type EmailDeliveryInsert = {
  client_id: string | null;
  project_id: string | null;
  channel: "email";
  recipient_kind: string;
  recipient_reference: string;
  template_key: string;
  subject: string | null;
  body: string;
  priority: string;
  metadata: Record<string, unknown>;
};

export type EmailStore = {
  getClient: (clientId: string) => Promise<ClientContact | null>;
  listOwnerEmails: () => Promise<string[]>;
  hasEmailCopy: (sourceDeliveryId: string, recipient: string) => Promise<boolean>;
  insertEmailDelivery: (row: EmailDeliveryInsert) => Promise<void>;
  getBookingContact: (requestId: string, clientId: string) => Promise<{ contact_email: string | null; requested_start_at: string } | null>;
};

// Conservative on purpose: money events, a file that was held back, a customer request, a moment that waits for the client (a question, a reply, a domain),
// their site going live, and the owner alerts that need a human.
// Extend this list deliberately; everything else stays in-app. business_setup_denied is NOT here: the database paid-capability guard (migration 246) refuses
// every external send for a client that is not approved with active billing, and a denied client never is, so that email could never be sent.
export const CLIENT_EMAIL_TEMPLATES: ReadonlySet<string> = new Set([
  "billing_payment_succeeded",
  "billing_payment_failed",
  "billing_past_due_reminder",
  "client_file_quarantined",
  "new_commerce_request",
  "new_order",
  "new_lead",
  "urgent_new_lead",
  "account_more_info_needed",
  "account_team_message",
  "account_plan_changed",
  "account_plan_change_declined",
  "account_change_declined",
  "account_report_ready",
  "account_cancelled",
  "account_service_paused",
  "account_back",
  "account_open_again",
  "account_look_at_website",
  "account_look_reminder",
  "billing_payment_due_soon",
  "billing_payment_due",
  "business_production_published",
  "business_domain_connected",
  "business_domain_action_required",
  "booking_request_new",
  "booking_request_cancelled",
  "privacy_delete_scheduled",
  "website_change_status", // only when the change needs an answer, see emailedTemplate()
]);

// A website visitor types their own name and message into a client's contact form. That text must never reach an email sent from our domain (a visitor could write
// "verify your account at ..." as their name), so these emails use fixed wording and the client reads the real lead after signing in.
const FIXED_EMAIL_COPY: Readonly<Record<string, { subject: string; body: string }>> = {
  new_order: { subject: "New store order", body: "You have a new order in your store. Sign in to your Terium portal to see it and confirm payment." },
  new_lead: { subject: "New website lead", body: "You have a new inquiry from your website. Sign in to your Terium portal to read it and reply." },
  account_more_info_needed: { subject: "We need one more detail for your website", body: "We have a question about your website setup. Sign in to your Terium portal to answer it, and we go on right after." },
  account_team_message: { subject: "New message from Terium", body: "The Terium team wrote to you. Sign in to your Terium portal to read it and reply." },
  business_production_published: { subject: "Your website is live", body: "Your website is online. Sign in to your Terium portal to see it." },
  business_domain_connected: { subject: "Your domain is connected", body: "Your own web address now opens your website. Sign in to your Terium portal to see it." },
  business_domain_action_required: { subject: "Your domain needs a step from you", body: "Your web address is not connected yet and needs a step from you. Sign in to your Terium portal to see exactly what to do." },
  booking_request_new: { subject: "New booking request", body: "You have a new booking request from your website. Sign in to your Terium portal to see it and answer." },
  booking_request_cancelled: { subject: "A booking was cancelled", body: "A customer cancelled a booking. Sign in to your Terium portal to see which one." },
  website_change_status: { subject: "Your website change needs an answer", body: "We need an answer from you before we can go on with your website change. Sign in to your Terium portal to read the question." },
  account_owner_new_signup: { subject: "New client signed up", body: "A new client made an account. Sign in to your Terium owner pages to see who it is." },
  account_owner_client_paid: { subject: "A client says they have paid", body: "A client pressed \"I have paid\". Check that the money arrived, then switch their plan on from the Billing page of your owner pages." },
  account_owner_payment_received: { subject: "A client paid", body: "A client's payment arrived. Sign in to your Terium owner pages and open Billing to see their status." },
  account_owner_payment_link: { subject: "A client asked how to pay", body: "A client is ready to pay and asked for a payment link. Sign in to your Terium owner pages to reply." },
  account_owner_cancel_request: { subject: "A client asked to cancel", body: "A client asked to cancel their plan. Sign in to your Terium owner pages to reply." },
  account_owner_client_message: { subject: "New message from a client", body: "A client wrote to you. Sign in to your Terium owner pages to read it and reply." },
  account_owner_setup_sent: { subject: "A website setup waits for your review", body: "A client sent their website setup. Sign in to your Terium owner pages to look at it and approve it." },
  account_owner_plan_change: { subject: "A client asked to change their plan", body: "A client asked for a different plan. Sign in to your Terium owner pages to decide." },
  account_owner_payment_late: { subject: "A client is late with a payment", body: "A client has not paid for five days after their date. We reminded them. If the money did arrive, sign in to your Terium owner pages and record it under Billing." },
  account_owner_payment_missing: { subject: "No card payment seen for a client", body: "A client who pays through Stripe had a payment date, but we saw no payment. Sign in to your Terium owner pages and open Billing to see who it is, then look it up in Stripe." },
  account_owner_change_waiting: { subject: "A website change waits for you", body: "A client asked for a website change that needs you. Sign in to your Terium owner pages and open Exceptions to decide." },
  account_plan_changed: { subject: "Your plan was changed", body: "Your new plan is on. Sign in to your Terium portal to see what it includes and what it costs." },
  account_plan_change_declined: { subject: "About the plan you asked for", body: "We could not make the plan change you asked for, so your plan stays the same. Sign in to your Terium portal and open Settings to read why." },
  account_report_ready: { subject: "Your monthly website report is ready", body: "See what your website brought in last month. Sign in to your Terium portal and open Reports to read it." },
  account_cancelled: { subject: "Your Terium plan is cancelled", body: "Your plan is cancelled and you are not billed any more. You can still sign in to your Terium portal and download your data. If this is a mistake, write to us there." },
  account_service_paused: { subject: "Your Terium service is paused", body: "Your payment is still open, so new work waits until it is settled. Sign in to your Terium portal and open Billing to see how to pay, or write to us there if something is wrong." },
  account_back: { subject: "Welcome back to Terium", body: "Your plan is back. We are still switching things on, so new orders, requests and inquiries are not open yet. You get a message when they are." },
  account_open_again: { subject: "You are open again", body: "New orders, requests, inquiries and booking requests come in again. Sign in to your Terium portal to see them." },
  account_look_at_website: { subject: "Your new website is ready to look at", body: "Your new website is ready. Sign in to your Terium portal to look at it, then put it online or tell us what to change." },
  account_look_reminder: { subject: "Your new website goes online tomorrow", body: "Your new website goes online by itself tomorrow. If you want something changed first, sign in to your Terium portal and tell us." },
  account_change_declined: { subject: "About the website change you asked for", body: "We could not make a website change you asked for. Sign in to your Terium portal and open Website changes to read why." },
  privacy_delete_scheduled: { subject: "Your Terium account will be deleted", body: "Your account and everything in it will be deleted in 30 days or more. Sign in to your Terium portal and open Security and privacy to see the day, download your data, or keep your account." },
  account_owner_link_asked: { subject: "A company wants to buy Web Link", body: "A company asked for a Web Link plan and waits for your price. Sign in to your Terium owner pages and open Web Link to answer." },
  account_owner_link_paid: { subject: "A Web Link company says they paid", body: "Check that the money arrived, then open their jobs on the Web Link page of your owner pages." },
  account_owner_link_stop: { subject: "A Web Link company wants to stop", body: "Stop their monthly payment first, then end their plan on the Web Link page of your owner pages." },
  security_owner_deletion_asked: { subject: "A client asked to delete their data", body: "A client asked to delete their account. If they still pay, stop their payment first. Sign in to your Terium owner pages and open Security to see who it is." },
  security_owner_deletion_done: { subject: "A client's data was deleted", body: "Their website, its code and their Stripe customer still have to be removed by hand. Sign in to your Terium owner pages and open Security for the list." },
  security_owner_backup_missed: { subject: "Last night's backup did not work", body: "The nightly backup has not finished for more than a day. Older backups are still safe. Sign in to your Terium owner pages, or ask Claude to look at it." },
  security_owner_site_changed: { subject: "A live website changed without an update from us", body: "One of your client websites is not what we published. Sign in to your Terium owner pages and open Exceptions to see which one. If you did not change it yourself, open Live websites and go back to the last good version." },
  security_owner_site_down: { subject: "A client website is not working", body: "One of your client websites did not pass its check, also after trying again. Sign in to your Terium owner pages and open Exceptions to see which one." },
  urgent_new_lead: { subject: "Urgent new website lead", body: "You have an urgent inquiry from your website. Sign in to your Terium portal to read it and reply." },
};

export const OWNER_EMAIL_TEMPLATES: ReadonlySet<string> = new Set([
  "billing_freeze_review_owner_attention",
  "billing_processor_connection_required",
  "account_owner_new_signup",
  "account_owner_client_paid",
  "account_owner_payment_received",
  "account_owner_payment_link",
  "account_owner_cancel_request",
  "account_owner_client_message",
  "account_owner_setup_sent",
  "account_owner_plan_change",
  "account_owner_payment_late",
  "account_owner_payment_missing",
  "account_owner_change_waiting",
  "account_owner_link_asked",
  "account_owner_link_paid",
  "account_owner_link_stop",
  "security_owner_backup_missed",
  "security_owner_deletion_asked",
  "security_owner_deletion_done",
  "security_owner_site_changed",
  "security_owner_site_down",
  "client_file_caught_owner",
]);

// A website change sends a status notice at every step. Only the step that waits for the client is worth an email.
function emailedTemplate(source: DeliveryRow): boolean {
  return CLIENT_EMAIL_TEMPLATES.has(source.template_key) && (source.template_key !== "website_change_status" || source.metadata?.status === "needs_info");
}

export const MAX_OWNER_RECIPIENTS = 5;
const BLOCKED_CLIENT_STATUSES: ReadonlySet<string> = new Set(["archived", "dormant"]);
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isDeliverableEmail(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const email = value.trim();
  if (email.length < 6 || email.length > 254 || !EMAIL_PATTERN.test(email)) return false;
  // Reserved test domains can never receive mail; QA fixtures use them.
  const domain = email.split("@")[1].toLowerCase();
  return !(domain === "invalid" || domain.endsWith(".invalid") || domain === "example.com" || domain === "example.org" || domain === "example.net");
}

export function emailNotificationsEnabled(value: string | undefined | null): boolean {
  return String(value ?? "").trim().toLowerCase() === "true";
}

export type SiblingResult = { created: number; skipped: string | null };

// Creates the email copy (or copies, one per owner) of an in-app delivery. Safe to call twice: an existing copy for the same recipient is never duplicated.
export async function ensureEmailCopies(store: EmailStore, source: DeliveryRow, enabled: boolean): Promise<SiblingResult> {
  if (!enabled) return { created: 0, skipped: "email_notifications_off" };
  if (source.channel !== "in_app") return { created: 0, skipped: "not_in_app" };

  let recipients: string[];
  if (source.recipient_kind === "client") {
    if (!emailedTemplate(source)) return { created: 0, skipped: "template_not_emailed" };
    if (!source.client_id) return { created: 0, skipped: "no_client" };
    const client = await store.getClient(source.client_id);
    if (!client) return { created: 0, skipped: "client_not_found" };
    if (client.qa_only) return { created: 0, skipped: "qa_only_client" };
    if (client.status && BLOCKED_CLIENT_STATUSES.has(client.status)) return { created: 0, skipped: "client_status_blocked" };
    if (!isDeliverableEmail(client.contact_email)) return { created: 0, skipped: "no_deliverable_client_email" };
    recipients = [client.contact_email.trim().toLowerCase()];
  } else if (source.recipient_kind === "owner") {
    if (!OWNER_EMAIL_TEMPLATES.has(source.template_key)) return { created: 0, skipped: "template_not_emailed" };
    if (source.client_id) {
      // An owner alert about a QA-only client stays in-app, exactly like client mail.
      const client = await store.getClient(source.client_id);
      if (client?.qa_only) return { created: 0, skipped: "qa_only_client" };
    }
    const owners = (await store.listOwnerEmails()).filter(isDeliverableEmail).map((e) => e.trim().toLowerCase());
    recipients = [...new Set(owners)].slice(0, MAX_OWNER_RECIPIENTS);
    if (recipients.length === 0) return { created: 0, skipped: "no_deliverable_owner_email" };
  } else {
    return { created: 0, skipped: "recipient_kind_not_emailed" };
  }

  let created = 0;
  for (const recipient of recipients) {
    if (await store.hasEmailCopy(source.id, recipient)) continue;
    await store.insertEmailDelivery({
      client_id: source.client_id,
      project_id: source.project_id ?? null,
      channel: "email",
      recipient_kind: source.recipient_kind,
      recipient_reference: recipient,
      template_key: source.template_key,
      subject: FIXED_EMAIL_COPY[source.template_key]?.subject ?? source.subject,
      body: FIXED_EMAIL_COPY[source.template_key]?.body ?? source.body,
      priority: source.priority,
      metadata: { email_of_delivery_id: source.id, email_copy: true },
    });
    created += 1;
  }
  return { created, skipped: null };
}

export type RecipientResult = { email: string; reason?: undefined } | { email: null; reason: string };

// For an email-channel row about to be sent: use its own address when valid; otherwise (digests) fall back to the client's contact email.
export async function resolveRecipientEmail(store: EmailStore, delivery: DeliveryRow): Promise<RecipientResult> {
  if (isDeliverableEmail(delivery.recipient_reference)) return { email: delivery.recipient_reference.trim().toLowerCase() };
  if (delivery.recipient_kind === "client" && delivery.client_id) {
    const client = await store.getClient(delivery.client_id);
    if (!client) return { email: null, reason: "client_not_found" };
    if (client.qa_only) return { email: null, reason: "qa_only_client" };
    if (!isDeliverableEmail(client.contact_email)) return { email: null, reason: "no_deliverable_client_email" };
    return { email: client.contact_email.trim().toLowerCase() };
  }
  // The answer to somebody who asked for an appointment (draft 72). Only the request's id is kept in the queue; the address is read here, at the last moment.
  if (delivery.recipient_kind === "lead" && /^booking_customer_(confirmed|declined|cancelled)$/.test(delivery.template_key) && delivery.client_id) {
    const client = await store.getClient(delivery.client_id);
    if (!client) return { email: null, reason: "client_not_found" };
    if (client.qa_only) return { email: null, reason: "qa_only_client" };
    const requestId = delivery.metadata?.booking_request_id;
    const contact = typeof requestId === "string" ? await store.getBookingContact(requestId, delivery.client_id) : null;
    if (!contact) return { email: null, reason: "booking_request_deleted" };
    if (!(Date.parse(contact.requested_start_at) > Date.now())) return { email: null, reason: "booking_time_passed" };
    if (!isDeliverableEmail(contact.contact_email)) return { email: null, reason: "no_deliverable_customer_email" };
    return { email: contact.contact_email.trim().toLowerCase() };
  }
  return { email: null, reason: "no_recipient_address" };
}
