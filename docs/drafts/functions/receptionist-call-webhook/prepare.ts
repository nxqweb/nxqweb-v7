// Sets up our side at the phone company with one press of the owner's button, so nobody copies settings by hand: hands over the AI key, creates (or renews) the one stored
// assistant and the phone app that sends us the calls. Creates nothing that costs money: no number is bought and no call is placed. Safe to press again: it renews what is there.
// Written from the company's public API description (read again 2026-12-27), tested with made-up answers only.
import { assistantSetup } from "./telnyx.ts";

const API = "https://api.telnyx.com/v2";
const VOICE = "Telnyx.KokoroTTS.af_heart";
type Raw = Record<string, unknown>;
const rec = (value: unknown): Raw => (value && typeof value === "object" && !Array.isArray(value) ? value as Raw : {});
const id = (value: unknown) => (typeof value === "string" && /^[A-Za-z0-9_-]{3,100}$/.test(value) ? value : null);

// None of this is secret: names and ids at the phone company.
export type PhoneSetup = { assistantId: string; appId: string; model: string; preparedAt: string };
export type PrepareProblem = "phone_key" | "ai_key" | "no_claude" | "company";
export type Prepared = { ok: true; setup: PhoneSetup } | { ok: false; reason: PrepareProblem };

export function savedSetup(value: unknown): PhoneSetup | null {
  const saved = rec(value); const assistantId = id(saved.assistantId); const appId = id(saved.appId);
  return assistantId && appId ? { assistantId, appId, model: String(saved.model ?? ""), preparedAt: String(saved.preparedAt ?? "") } : null;
}

// The small, quick Claude for a phone call: the newest Haiku the company offers.
export function pickModel(answer: unknown): string | null {
  const names = (Array.isArray(rec(answer).data) ? rec(answer).data as unknown[] : []).map((model) => String(rec(model).id ?? "")).filter((name) => /^anthropic\/claude-haiku-\d/i.test(name));
  const version = (name: string) => (name.match(/haiku-(\d+)(?:-(\d{1,2})(?!\d))?/i) ?? []).slice(1).map((part) => Number(part ?? 0));
  return names.sort((a, b) => version(b)[0] - version(a)[0] || version(b)[1] - version(a)[1])[0] ?? null;
}

export async function preparePhone(input: { phoneKey: string; aiKey: string; callsUrl: string; saved: PhoneSetup | null; now: string; ask?: typeof fetch }): Promise<Prepared> {
  const ask = async (method: string, path: string, body?: Raw): Promise<{ status: number; body: Raw }> => {
    const answer = await (input.ask ?? fetch)(`${API}${path}`, {
      method, headers: { Authorization: `Bearer ${input.phoneKey}`, "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}), redirect: "error", signal: AbortSignal.timeout(15_000),
    });
    let read: unknown = null; try { read = await answer.json(); } catch { /* an empty answer is judged by its status */ }
    return { status: answer.status, body: rec(read) };
  };
  const good = (status: number) => status >= 200 && status < 300;
  // Update when we know it, create when we don't or when it was deleted there.
  const renew = async (known: string | null, method: string, path: string, body: Raw, idOf: (answer: Raw) => string | null) => {
    if (known) { const answer = await ask(method, `${path}/${encodeURIComponent(known)}`, body); if (good(answer.status)) return known; if (answer.status !== 404) return null; }
    const made = await ask("POST", path, body);
    return good(made.status) ? idOf(made.body) : null;
  };
  try {
    const models = await ask("GET", "/ai/openai/models");
    if (models.status === 401 || models.status === 403) return { ok: false, reason: "phone_key" };
    if (!good(models.status)) return { ok: false, reason: "company" };
    const model = pickModel(models.body);
    if (!model) return { ok: false, reason: "no_claude" };

    // The key gets a name made from its own fingerprint: the same key is handed over once, a new key gets a new name and the assistant moves to it.
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input.aiKey)));
    const keyName = `terium_claude_${[...digest.slice(0, 6)].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
    let known = false;
    for (let page = 1; page <= 10 && !known; page += 1) {
      const list = await ask("GET", `/integration_secrets?page%5Bnumber%5D=${page}&page%5Bsize%5D=100`);
      if (!good(list.status)) return { ok: false, reason: "company" };
      const rows = Array.isArray(list.body.data) ? list.body.data as unknown[] : [];
      known = rows.some((row) => rec(row).identifier === keyName);
      if (rows.length < 100) break;
    }
    if (!known && !good((await ask("POST", "/integration_secrets", { identifier: keyName, type: "bearer", token: input.aiKey })).status)) return { ok: false, reason: "ai_key" };

    const assistantId = await renew(input.saved?.assistantId ?? null, "POST", "/ai/assistants", assistantSetup({ model, modelKeyRef: keyName, voice: VOICE }), (answer) => id(answer.id));
    if (!assistantId) return { ok: false, reason: "company" };
    const app = { application_name: "Terium receptionist", webhook_event_url: input.callsUrl, webhook_api_version: "2", call_cost_in_webhooks: true, active: true };
    const appId = await renew(input.saved?.appId ?? null, "PATCH", "/call_control_applications", app, (answer) => id(rec(answer.data).id));
    if (!appId) return { ok: false, reason: "company" };
    return { ok: true, setup: { assistantId, appId, model, preparedAt: input.now } };
  } catch { return { ok: false, reason: "company" }; }
}
