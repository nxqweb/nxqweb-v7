// calendar-feed: the private calendar link of one business, read by a calendar app (which cannot sign in, so the long secret in the address is the key).
// Draft, NOT in supabase/functions: see README.md in this folder. Read-only; it answers the same "not found" for a wrong, ended or malformed link.
import { createClient } from "../_shared/database-client.ts";
import { calendarFile, eventsFrom, tokenFromPath } from "./core.ts";
import { serverKeyIfSet } from "../_shared/database-keys.ts";

const notFound = () => new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

Deno.serve(async (req) => {
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method not allowed", { status: 405 });
  const token = tokenFromPath(new URL(req.url).pathname);
  if (!token) return notFound();
  try {
    const url = Deno.env.get("SUPABASE_URL")?.trim(); const key = serverKeyIfSet();
    if (!url || !key) throw new Error("not configured");
    const admin = createClient(url, key, { auth: { persistSession: false } });
    const result = await admin.rpc("nxq_calendar_feed", { p_token: token });
    if (result.error) throw new Error("feed failed");
    if (result.data === null) return notFound();
    return new Response(req.method === "HEAD" ? null : calendarFile(eventsFrom(result.data), new Date()), {
      headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'inline; filename="appointments.ics"', "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex", "X-Content-Type-Options": "nosniff" },
    });
  } catch {
    // Calendar apps keep what they have and try again later on a 503. No reason is given.
    return new Response("Try again later", { status: 503, headers: { "Retry-After": "900", "Cache-Control": "no-store" } });
  }
});
