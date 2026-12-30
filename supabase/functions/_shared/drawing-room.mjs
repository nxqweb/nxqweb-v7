// The sealed room a home page is drawn in: one Claude Managed Agents session per site, on Anthropic's side (docs: platform.claude.com/docs/en/managed-agents).
//  * The room has a browser and Node, can reach one address (the npm registry, for free fonts) and nothing of ours: no key, no database, no other client, no code of the portal.
//  * Every session carries a hard stop in dollars that Anthropic itself enforces. It can go over by one answer at most, so more than the stop is held back before it starts.
//  * What comes out is one file, drawing.json. It is data until drawing-judge.mjs has read every line of it.
// fetch is passed in, so the tests can be the other side. Every function returns plain values and throws RoomError for anything unexpected.
import { ARTIST } from "./site-ideas.mjs";
import { DRAWING_TOOLS } from "./drawing-tools.mjs";

export class RoomError extends Error { constructor(message, status = 0) { super(message); this.name = "RoomError"; this.status = status; } }
const API = "https://api.anthropic.com/v1"; const LONGEST = 20_000; const LARGEST = 6_000_000;
function scramble(text) { let h = 5381; for (let i = 0; i < text.length; i += 1) h = (Math.imul(h, 33) ^ text.charCodeAt(i)) >>> 0; return h.toString(36); }
export const ROOM = Object.freeze({
  environment: { name: "terium-drawing-room-1", config: { type: "cloud", networking: { type: "limited", allowed_hosts: ["registry.npmjs.org"], allow_package_managers: false, allow_mcp_servers: false } } },
  agent: {
    model: { id: "claude-opus-5-6", effort: "high" }, system: ARTIST,
    tools: [{ type: "agent_toolset_20260401", default_config: { enabled: false, permission_policy: { type: "always_allow" } }, configs: ["bash", "read", "write", "edit"].map((name) => ({ name, enabled: true })) }],
  },
});
export const agentName = () => `terium-artist-${scramble(JSON.stringify(ROOM.agent))}`; // new instructions make a new artist; the old one stays with the drawings it already started

/** @param {{ token: string, fetch: typeof globalThis.fetch }} deps */
export function drawingRoom({ token, fetch: ask }) {
  async function call(method, path, body, { raw = false } = {}) {
    const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), LONGEST); const form = body instanceof FormData;
    try {
      const res = await ask(`${API}${path}`, { method, redirect: "error", signal: controller.signal, headers: { "x-api-key": token, "anthropic-version": "2023-06-01", "anthropic-beta": "managed-agents-2026-04-01", ...(body && !form ? { "Content-Type": "application/json" } : {}) }, ...(body ? { body: form ? body : JSON.stringify(body) } : {}) });
      const text = await res.text(); if (!res.ok) throw new RoomError(`${method} ${path.split("?")[0].replace(/\/[a-z]+_[\w-]+/g, "/…")} answered ${res.status}`, res.status); // never the answer itself: it may repeat the client's words
      if (text.length > LARGEST) throw new RoomError("too much came back"); return raw ? text : text ? JSON.parse(text) : {};
    } catch (error) { if (error instanceof RoomError) throw error; throw new RoomError("no answer"); } finally { clearTimeout(timer); }
  }
  const findOrMake = async (path, name, body) => {
    let page = ""; for (let i = 0; i < 5; i += 1) { const list = await call("GET", `/${path}?limit=100${page}`); const found = (list.data ?? []).find((x) => x.name === name && !x.archived_at); if (found) return found.id; if (!list.next_page) break; page = `&page=${encodeURIComponent(list.next_page)}`; }
    return (await call("POST", `/${path}`, { name, ...body })).id;
  };
  const upload = async (name, content) => { const form = new FormData(); form.append("file", new Blob([content], { type: name.endsWith(".json") ? "application/json" : "text/plain" }), name); return (await call("POST", "/files", form)).id; };
  const limit = (cents) => ({ type: "limit", max_list_cost: { amount: String(Math.floor(cents)), currency: "USD" } });
  const said = (text) => ({ type: "user.message", content: [{ type: "text", text }] });
  const cents = (session) => Number(session?.usage?.list_cost?.amount);

  return {
    // Starts a drawing. Returns { session, files }: what has to be remembered and tidied up later.
    async open({ brief, facts, cap, key }) {
      const [environment, agent] = [await findOrMake("environments", ROOM.environment.name, { config: ROOM.environment.config }), await findOrMake("agents", agentName(), ROOM.agent)];
      const files = [await upload("tools.mjs", DRAWING_TOOLS), await upload("facts.json", JSON.stringify(facts))];
      const session = await call("POST", "/sessions", { agent, environment_id: environment, title: "Home page", metadata: { key }, budget: limit(cap), resources: files.map((id, i) => ({ type: "file", file_id: id, mount_path: ["/tools.mjs", "/facts.json"][i] })), initial_events: [said(brief)] });
      if (!/^[\w-]{6,80}$/.test(session.id ?? "")) throw new RoomError("no session"); return { session: session.id, files };
    },
    // An answer that got lost on the way may still have started a drawing, and that costs money. Looks for it by our own key.
    async find(key) { const list = await call("GET", "/sessions?limit=100"); return (list.data ?? []).find((s) => s.metadata?.key === key)?.id ?? ""; },
    // { state: "working" | "waiting" | "ended", cents }. waiting = finished, stopped at its limit, or stuck; what it handed over tells which.
    async look(session) {
      const s = await call("GET", `/sessions/${session}`); const spent = cents(s);
      return { state: s.status === "terminated" ? "ended" : s.status === "idle" ? "waiting" : "working", cents: Number.isFinite(spent) && spent >= 0 ? spent : null };
    },
    // What was packed last, as { id, drawing }, or null. known: the one we have seen already.
    async collect(session, known = "") {
      const list = await call("GET", `/files?scope_id=${session}&limit=100`); const packed = (list.data ?? []).filter((f) => /(?:^|\/)drawing\.json$/.test(f.filename ?? "") && f.id !== known).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0];
      if (!packed) return null; let drawing = null; try { drawing = JSON.parse(await call("GET", `/files/${packed.id}/content`, null, { raw: true })); } catch (error) { if (error instanceof RoomError && error.message !== "too much came back") throw error; }
      return { id: packed.id, drawing };
    },
    async say(session, text) { await call("POST", `/sessions/${session}/events`, { events: [said(text)] }); },
    async allow(session, cap) { await call("POST", `/sessions/${session}`, { budget: limit(cap) }); },
    async stop(session) { await call("POST", `/sessions/${session}/events`, { events: [{ type: "user.interrupt" }] }); },
    // Nothing of a client stays behind on the other side.
    async close(session, files = []) { for (const path of [`/sessions/${session}`, ...files.map((id) => `/files/${id}`)]) await call("DELETE", path).catch((error) => { if (error.status !== 404) throw error; }); },
  };
}
// What came out of the room, cut down to what we know how to read.
export function readHandover(raw) {
  const text = (v) => (typeof v === "string" ? v : ""); const files = raw?.files && typeof raw.files === "object" && !Array.isArray(raw.files) ? Object.fromEntries(Object.entries(raw.files).filter(([, v]) => typeof v === "string").slice(0, 30)) : {};
  const picture = (v) => /^\/9j\/[A-Za-z0-9+/=]{200,400000}$/.test(text(v)); const pictures = { wide: (raw?.pictures?.wide ?? []).filter?.(picture).slice(0, 12) ?? [], phone: (raw?.pictures?.phone ?? []).filter?.(picture).slice(0, 12) ?? [] };
  return Object.keys(files).length ? { files, pictures, prints: Array.isArray(raw.prints) ? raw.prints.map(text).slice(0, 2) : [] } : null;
}
