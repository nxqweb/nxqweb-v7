// Manual-testing harness (never part of the production build): the "Google and local search" page with an in-memory database and a pretend Google, so it can be checked in a real browser
// before any of the real parts exist. ?gw=none (switched off), ?seed=1 (details already saved), ?google=1 (show the connect card), ?google=connected (already connected), ?asks=1 (the Reviews page with "Who to ask").
import { createRoot } from "react-dom/client";
import "../../../src/styles/nxq.css";
import "../../../src/styles/portal-premium.css";
import "../../../src/styles/portal-polish.css";
import "../../../src/styles/final-frontend-polish.css";
import "../../../src/styles/plan-forms.css";
import "../../../src/styles/nxqx-neural-glass.css";
import "../../../src/styles/premium-v2.css";
import { ClientGoogle } from "../../../src/pages/ClientGoogle";
import { ClientReviews } from "../../../src/pages/ClientReviews";
import { factsStateFromRow, factsToRow, type BusinessFacts, type BusinessFactsApi } from "../../../src/lib/businessFacts";
import { reviewAsksFromRow, type ReviewAsksApi } from "../../../src/lib/reviewAsks";
import { CONSENT_VERSION, handle, type Deps } from "../../../docs/drafts/functions/google-business/core";

const params = new URLSearchParams(window.location.search);
const suggested = { name: "Maple Street Bikes", phone: "(512) 555-0100", city: "Austin", region: "TX", hours: [{ weekday: 1, start: "09:00", end: "17:00" }, { weekday: 5, start: "18:00", end: "24:00" }, { weekday: 6, start: "00:00", end: "02:00" }] };
let saved: Record<string, unknown> | null = params.get("seed") ? { ...suggested, website: "https://maplebikes.example", description: "We fix bikes. 20% off this week at maplebikes.com!", customers_visit: true, address_line: "1 Main St", postal: "78701", country: "US" } : null;
const factsApi: BusinessFactsApi = {
  load: async () => factsStateFromRow({ saved, suggested, review_url: params.get("seed") ? "https://g.page/r/abc/review" : null }),
  save: async (facts: BusinessFacts) => { saved = factsToRow(facts); (window as unknown as { __saved: unknown }).__saved = saved; return factsStateFromRow({ saved, suggested, review_url: null }); },
};

// The REAL rules of the draft function against a pretend Google that lives in this page.
const place: Record<string, unknown> = { name: "locations/123", title: "Maple Street Bikes", phoneNumbers: { primaryPhone: "512-555-0100" }, websiteUri: "https://old.example/", profile: { description: "" }, regularHours: { periods: [] }, metadata: { mapsUri: "https://maps.google.com/maps?cid=1" } };
type Profile = NonNullable<Awaited<ReturnType<Deps["state"]>>["profile"]>;
const fresh = (location: string | null): Profile => ({ status: "connected", location_id: location, autopilot: false, last_sent: {}, connected_at: "", consent_at: "" });
let profile: Profile | null = params.get("google") === "connected" ? fresh("locations/123") : null;
const log: unknown[] = [];
const deps: Deps = {
  state: async () => ({ profile: profile ? { ...profile } : null, log: [...log] }),
  facts: async () => { const f = factsStateFromRow({ saved }).saved; return f ? { name: f.name, phone: f.phone, website: f.website, description: f.description, byAppointment: f.byAppointment, hours: f.hours } : null; },
  signInStart: async () => undefined, signInTake: async () => CONSENT_VERSION, connect: async () => { profile = fresh(null); }, token: async () => "pretend", choose: async (_c, id) => { if (profile) profile.location_id = id; return true; },
  event: async (_c, e) => { log.unshift({ at: new Date().toISOString(), kind: e.kind, fields: e.fields ?? [], by: e.by ?? "client" }); if (!profile) return; Object.assign(profile.last_sent, e.marks); if (e.kind === "autopilot_on") profile.autopilot = true; if (e.kind === "autopilot_off") profile.autopilot = false; if (e.kind === "disconnected") profile = null; },
  send: async (request) => {
    const url = new URL(request.url);
    if (url.hostname === "oauth2.googleapis.com") return { status: 200, body: { access_token: "pretend", refresh_token: "pretend-long-value", scope: "https://www.googleapis.com/auth/business.manage" } };
    if (url.pathname.endsWith("/accounts")) return { status: 200, body: { accounts: [{ name: "accounts/1" }] } };
    if (url.pathname.endsWith("/locations")) return { status: 200, body: { locations: [{ name: "locations/123", title: "Maple Street Bikes", storefrontAddress: { locality: "Austin", administrativeArea: "TX" } }] } };
    if (request.method === "PATCH" && url.searchParams.get("validateOnly") === "false") Object.assign(place, JSON.parse(request.body ?? "{}"));
    return { status: 200, body: structuredClone(place) };
  },
  random: () => "ab".repeat(32),
};
const googleApi = params.get("google") ? (body: Record<string, unknown>) => handle({ clientId: "11111111-1111-4111-8111-111111111111", userId: "22222222-2222-4222-8222-222222222222" }, body, deps, { clientId: "pretend", clientSecret: "pretend", returnUrl: "https://portal.example.test/client/google" }) : null;
const returned = params.get("google") === "returned" ? { code: "pretend-code-1", state: "ab".repeat(32) } : null;

const people = [{ appointment_id: "a1", name: "Ann Lee", email: "ann@example.com", phone: "(555) 010-1111", service_name: "Full tune-up", ended_at: "2026-12-20T20:00:00Z", timezone: "America/Chicago" }, { appointment_id: "a2", name: "Bartholomew Featherstonehaugh-Williamson", email: "", phone: "5550102222", service_name: "Flat repair", ended_at: "2026-12-19T20:00:00Z", timezone: "America/Chicago" }];
const recent: Record<string, unknown>[] = [];
const asksState = () => reviewAsksFromRow({ available: true, review_url: "https://g.page/r/abc/review", business_name: "Maple Street Bikes", people: people.filter((p) => !recent.some((r) => r.appointment_id === p.appointment_id)), recent, asked_last_30_days: recent.filter((r) => r.outcome === "asked").length });
const asks: ReviewAsksApi = { load: async () => asksState(), mark: async (id, mark) => { const at = recent.findIndex((r) => r.appointment_id === id); if (at >= 0) recent.splice(at, 1); if (mark) recent.unshift({ appointment_id: id, name: people.find((p) => p.appointment_id === id)?.name, ...mark }); return asksState(); } };
const reviewSettings = { hasSettings: true, reviewUrl: "https://g.page/r/abc/review", businessName: "Maple Street Bikes" };

createRoot(document.getElementById("root") as HTMLElement).render(params.get("asks")
  ? <ClientReviews gateway={{ load: async () => reviewSettings, save: async () => reviewSettings }} asks={asks} />
  : <ClientGoogle api={params.get("gw") === "none" ? null : factsApi} google={googleApi} returned={returned} />);
