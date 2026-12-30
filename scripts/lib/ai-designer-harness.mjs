// Runs the REAL design-client-site function inside Deno, with a pretend database and a pretend AI. Started by scripts/test-ai-designer-function.mjs (the import map swaps the Supabase client for createClient below).
const { Deno } = globalThis;
let db;
export function createClient() {
  const row = (table) => db[table] ?? null;
  return {
    auth: { getUser: async (token) => ({ data: { user: token === "client-token" ? { id: "user-1" } : null }, error: null }) },
    from: (table) => { const q = { select: () => q, eq: () => q, order: () => q, limit: () => q, maybeSingle: async () => ({ data: row(table), error: null }) }; return q; },
    rpc: async (name, args) => {
      db.calls.push({ name, args });
      if (name === "nxq_ai_hold") return { data: db.hold ?? { allowed: true, repeated: false, status: "held" }, error: null };
      if (name === "nxq_site_design_take") return { data: db.busy ? { busy: true, work: db.work } : { busy: false, work: db.work, token: "lock-1" }, error: null };
      if (name === "nxq_site_design_save") { if (args.new_work) db.work = args.new_work; return { data: args.lock_token === "lock-1", error: null }; }
      if (name === "nxq_site_design_marks") return { data: [], error: null };
      if (name === "nxq_site_drawing_put") { if (args.lock_token !== "lock-1") return { data: false, error: null }; if (args.act === "put") db.fresh = args.new_drawing; if (args.act === "take") { db.kept = db.fresh; db.fresh = null; } if (args.act === "drop") db.fresh = null; return { data: true, error: null }; }
      if (name === "nxq_site_drawing_get") return { data: (args.which === "new" ? db.fresh : db.kept) ?? null, error: null };
      return { data: { ok: true }, error: null };
    },
  };
}
if (import.meta.main) await (await import(import.meta.resolve("npm:@supabase/supabase-js@2"))).runScenarios(JSON.parse(Deno.readTextFileSync(Deno.args[1])), Deno.args[0]);

// The other side of the drawing room, only what the function asks for.
function pretendRoom(path, init, s, sent) {
  const method = init?.method ?? "GET"; sent.push({ room: `${method} ${path}`, body: typeof init?.body === "string" ? JSON.parse(init.body) : null });
  if (s.room === "down") throw new Error("connection lost");
  const json = (value) => new Response(JSON.stringify(value), { status: 200 });
  if (path.startsWith("/agents") || path.startsWith("/environments")) return json(method === "POST" ? { id: "made_1" } : { data: [] });
  if (path === "/files") return json({ id: "file_up_1" });
  if (path.startsWith("/files?")) return json({ data: s.handed ? [{ id: "file_1", filename: "drawing.json", created_at: "2026-01-01T00:00:00Z" }] : [] });
  if (path.endsWith("/content")) return json(s.handed);
  if (path.startsWith("/sessions?")) return json({ data: [] });
  return json({ id: "sesn_123456", status: s.status ?? "idle", usage: { list_cost: { amount: "150", currency: "USD" } } });
}
export async function runScenarios(scenarios, file) {
  let handler; const serve = Deno.serve; Deno.serve = (fn) => { handler = fn; };
  await import(file); Deno.serve = serve;
  const aiUrl = "https://api.anthropic.com/v1/messages";
  for (const s of scenarios) {
    db = { calls: [], work: s.work ?? {}, fresh: null, kept: s.kept ?? null, hold: s.hold, busy: s.busy, clients: { id: "11111111-1111-4111-8111-111111111111", status: "active", notes: "", ...s.client }, client_intakes: s.intake ?? null, product_family_tiers: s.tier ? { tier_key: s.tier } : null };
    for (const [key, value] of Object.entries({ SUPABASE_URL: "https://db.example.com", SUPABASE_SERVICE_ROLE_KEY: "pretend", SITE_DESIGNER_ENABLED: s.off ? "" : "true", SITE_DESIGNER_PORTAL_URL: "https://portal.example.com/x", NXQ_AI_MODEL_PROVIDER_URL: s.ownAi ? "https://ai.example.com/v1/messages" : "", NXQ_AI_MODEL_PROVIDER_MODEL: s.ownAi ? "our-model" : "", NXQ_AI_MODEL_PROVIDER_TOKEN: s.noKey ? "" : "pretend-key", NXQ_AI_MODEL_PROVIDER_PROTOCOL: "anthropic_messages" })) Deno.env.set(key, value);
    const sent = [];
    globalThis.fetch = async (url, init) => {
      if (String(url) !== aiUrl && String(url).startsWith("https://api.anthropic.com/v1/")) return pretendRoom(String(url).slice(28), init, s, sent);
      if (String(url) !== aiUrl) throw new Error("unexpected network call");
      sent.push(JSON.parse(init.body));
      if (s.ai === "down") throw new Error("connection lost");
      if (typeof s.ai === "number") return new Response("{}", { status: s.ai });
      return new Response(JSON.stringify({ stop_reason: s.stop ?? "end_turn", usage: { input_tokens: 3000, output_tokens: 2000 }, content: [{ type: "text", text: JSON.stringify(s.ai) }] }), { status: 200 });
    };
    const res = await handler(new Request("https://f.example.com", { method: s.method ?? "POST", headers: { authorization: `Bearer ${s.token ?? "client-token"}` }, ...(s.method ? {} : { body: s.raw ?? JSON.stringify(s.body) }) }));
    const text = await res.text();
    console.log(JSON.stringify({ name: s.name, status: res.status, origin: res.headers.get("access-control-allow-origin"), body: text ? JSON.parse(text) : null, sent, calls: db.calls, work: db.work }));
  }
}
