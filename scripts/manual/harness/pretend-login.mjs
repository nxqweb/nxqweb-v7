// A stand-in for Supabase's login service, with the rules of the staging project (its public settings, read 2026-12-30): a new login has to be confirmed by the link in the email,
// links work once and for an hour, one email a minute per address, a used or logged-out session is over, and two-step codes are real ones. No email leaves: GET /walk/mail lists them.
import crypto from "node:crypto";

const HOUR = 3600_000, MINUTE = 60_000;
const scramble = (password) => crypto.createHash("sha256").update(`walk${password}`).digest("hex");
const base32 = (bytes) => { let bits = "", out = ""; for (const byte of bytes) bits += byte.toString(2).padStart(8, "0"); for (let at = 0; at + 5 <= bits.length; at += 5) out += "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[parseInt(bits.slice(at, at + 5), 2)]; return out; };
/** The six numbers an authenticator app shows for this secret. */
export function appCode(secret, at = Date.now()) {
  const bits = [...secret].map((letter) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(letter).toString(2).padStart(5, "0")).join(""); const key = Buffer.from(bits.match(/.{8}/g).map((byte) => parseInt(byte, 2)));
  const step = Buffer.alloc(8); step.writeBigUInt64BE(BigInt(Math.floor(at / 30_000))); const mac = crypto.createHmac("sha1", key).update(step).digest(); const from = mac[19] & 15;
  return String((mac.readUInt32BE(from) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

export function pretendLogin({ psql, one, lit, sign, base }) {
  const mail = [], links = new Map(), sessions = new Map(), refresh = new Map(), lastMail = new Map(), asked = new Map();
  const bad = (status, code, msg) => [status, { code: status, error_code: code, msg }];
  const userRow = (where) => one(`select to_json(u) from auth.users u where ${where} limit 1;`);
  const byMail = (email) => userRow(`lower(email) = lower(${lit(email || "")})`);
  const factors = (id) => one(`select coalesce(json_agg(json_build_object('id', id, 'friendly_name', friendly_name, 'factor_type', factor_type, 'status', status, 'created_at', created_at, 'updated_at', updated_at)), '[]') from auth.mfa_factors where user_id = '${id}';`);
  const pending = new Map(); // user id -> the new address that still needs both yeses
  const out = (row) => ({ id: row.id, aud: "authenticated", role: "authenticated", email: row.email, email_confirmed_at: row.email_confirmed_at ?? undefined, confirmed_at: row.email_confirmed_at ?? undefined, last_sign_in_at: row.last_sign_in_at ?? undefined, created_at: row.created_at, updated_at: row.updated_at,
    ...(pending.has(row.id) ? { new_email: pending.get(row.id).to } : {}), app_metadata: { provider: "email", providers: ["email"], ...row.raw_app_meta_data }, user_metadata: row.raw_user_meta_data || {}, identities: [{ id: row.id, identity_id: row.id, user_id: row.id, provider: "email", identity_data: { email: row.email } }], factors: factors(row.id) });
  function session(row, { id = crypto.randomUUID(), aal = "aal1", amr = [{ method: "password", timestamp: Math.floor(Date.now() / 1000) }], fresh = true } = {}) {
    if (fresh) psql(`update auth.users set last_sign_in_at = now() where id = '${row.id}';`);
    sessions.set(id, { user: row.id, aal, amr });
    const user = out(row), token = crypto.randomBytes(9).toString("base64url"); refresh.set(token, id);
    return { access_token: sign({ sub: row.id, role: "authenticated", email: row.email, aal, session_id: id, app_metadata: user.app_metadata, user_metadata: user.user_metadata, amr }), token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: token, user };
  }
  const endAll = (user, except) => { for (const [id, held] of sessions) if (held.user === user && id !== except) sessions.delete(id); };
  /** Puts an email in the box. Returns the refusal when the last one to this address is under a minute old. */
  function send(to, type, user, back) {
    const wait = Math.ceil(((lastMail.get(to.toLowerCase()) ?? 0) + MINUTE - Date.now()) / 1000);
    if (wait > 0) return bad(429, "over_email_send_rate_limit", `For security purposes, you can only request this after ${wait} seconds.`);
    lastMail.set(to.toLowerCase(), Date.now());
    const token = crypto.randomBytes(16).toString("hex"); links.set(token, { type, user, to, until: Date.now() + HOUR });
    mail.push({ to, type, link: `${base}/auth/v1/verify?token=${token}&type=${type}&redirect_to=${encodeURIComponent(back || "http://127.0.0.1:5199")}` });
    return null;
  }
  /** Somebody clicks the link in an email: where the browser is sent to. */
  function click(query) {
    const back = query.get("redirect_to") || "http://127.0.0.1:5199", token = query.get("token"), link = links.get(token);
    const at = (words) => `${back.split("#")[0]}#${new URLSearchParams(words)}`;
    if (!link || link.until < Date.now() || link.type !== query.get("type")) return at({ error: "access_denied", error_code: "otp_expired", error_description: "Email link is invalid or has expired" });
    links.delete(token); let row = userRow(`id = '${link.user}'`); if (!row) return at({ error: "access_denied", error_code: "otp_expired", error_description: "Email link is invalid or has expired" });
    if (link.type === "email_change") {
      const change = pending.get(row.id); if (!change) return at({ error: "access_denied", error_code: "otp_expired", error_description: "Email link is invalid or has expired" });
      change.yes.add(link.to); if (change.yes.size < 2) return at({ message: "Confirmation link accepted. Please proceed to confirm link sent to the other email" });
      pending.delete(row.id); psql(`update auth.users set email = lower(${lit(change.to)}), updated_at = now() where id = '${row.id}';`);
    } else psql(`update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()), updated_at = now() where id = '${row.id}';`);
    row = userRow(`id = '${link.user}'`); const made = session(row, { amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }] });
    return at({ access_token: made.access_token, expires_at: made.expires_at, expires_in: made.expires_in, refresh_token: made.refresh_token, token_type: "bearer", type: link.type });
  }
  function answer(method, where, query, body, claims) {
    if (where === "settings") return [200, { external: { email: true }, disable_signup: false, mailer_autoconfirm: false }];
    if (where === "signup") {
      const email = String(body.email || "").trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return bad(400, "validation_failed", "Unable to validate email address: invalid format");
      if (String(body.password || "").length < 6) return [422, { code: 422, error_code: "weak_password", msg: "Password should be at least 6 characters.", weak_password: { reasons: ["length"] } }];
      const known = byMail(email);
      // Nobody learns whether an address already has a login: the answer looks the same, only without identities.
      if (known?.email_confirmed_at) return [200, { ...out(known), id: crypto.randomUUID(), user_metadata: body.data || {}, identities: [], factors: undefined }];
      if (known) return send(email, "signup", known.id, query.get("redirect_to")) ?? [200, out(known)];
      try { psql(`set search_path = auth; insert into auth.users(aud, role, email, raw_user_meta_data, raw_app_meta_data, encrypted_password) values ('authenticated', 'authenticated', ${lit(email)}, ${lit(JSON.stringify(body.data || {}))}::jsonb, '{"provider":"email","providers":["email"]}', '${scramble(body.password)}');`); }
      catch (error) { console.log(`signup refused by the database: ${error.message}`); return bad(500, "unexpected_failure", "Database error saving new user"); }
      const row = byMail(email); return send(email, "signup", row.id, query.get("redirect_to")) ?? [200, out(row)];
    }
    if (where === "token") {
      if (query.get("grant_type") === "refresh_token") {
        const id = refresh.get(body.refresh_token), held = sessions.get(id); const row = held && userRow(`id = '${held.user}'`); if (!row) return bad(400, "refresh_token_not_found", "Invalid Refresh Token: Refresh Token Not Found");
        return [200, session(row, { ...held, id, fresh: false })];
      }
      const row = byMail(body.email); if (!row || row.encrypted_password !== scramble(body.password)) return bad(400, "invalid_credentials", "Invalid login credentials");
      return row.email_confirmed_at ? [200, session(row)] : bad(400, "email_not_confirmed", "Email not confirmed");
    }
    if (where === "recover" || where === "resend") {
      const row = byMail(body.email); const wanted = where === "recover" ? row?.email_confirmed_at : body.type === "signup" && row && !row.email_confirmed_at;
      return (wanted && send(row.email, where === "recover" ? "recovery" : "signup", row.id, query.get("redirect_to"))) || [200, {}];
    }
    if (where.startsWith("admin/users")) { // server functions only
      if (claims?.role !== "service_role") return bad(403, "not_admin", "User not allowed");
      const id = where.split("/")[2]; const row = id && userRow(`id::text = ${lit(id)}`); if (!row) return bad(404, "user_not_found", "User not found");
      if (method === "DELETE") { try { psql(`delete from auth.users where id = '${row.id}';`); } catch (error) { console.log(`delete refused by the database: ${error.message}`); return bad(500, "unexpected_failure", "Database error deleting user"); } endAll(row.id); return [200, {}]; }
      return [200, out(row)];
    }
    // Everything below needs somebody who is signed in, in a session that is not over.
    if (!claims?.sub) return bad(401, "no_authorization", "This endpoint requires a valid Bearer token");
    const held = sessions.get(claims.session_id), row = userRow(`id = '${claims.sub}'`); if (!row) return bad(403, "user_not_found", "User from sub claim in JWT does not exist");
    if (!held) return bad(403, "session_not_found", "Session from session_id claim in JWT does not exist");
    if (where === "logout") { const scope = query.get("scope") || "global"; if (scope === "global") endAll(row.id); else if (scope === "others") endAll(row.id, claims.session_id); else sessions.delete(claims.session_id); return [204, {}]; }
    if (where === "user" && method === "GET") return [200, out(row)];
    if (where === "user") {
      if (factors(row.id).some((one) => one.status === "verified") && held.aal !== "aal2" && (body.password || body.email)) return bad(401, "insufficient_aal", "AAL2 session is required to update email or password when MFA is enabled.");
      if (body.password) {
        if (String(body.password).length < 6) return [422, { code: 422, error_code: "weak_password", msg: "Password should be at least 6 characters.", weak_password: { reasons: ["length"] } }];
        if (scramble(body.password) === row.encrypted_password) return bad(422, "same_password", "New password should be different from the old password.");
        psql(`update auth.users set encrypted_password = '${scramble(body.password)}', updated_at = now() where id = '${row.id}';`); endAll(row.id, claims.session_id);
      }
      if (body.data) psql(`update auth.users set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || ${lit(JSON.stringify(body.data))}::jsonb, updated_at = now() where id = '${row.id}';`);
      if (body.email && body.email.toLowerCase() !== row.email) {
        if (byMail(body.email)) return bad(422, "email_exists", "A user with this email address has already been registered");
        const refused = send(body.email.toLowerCase(), "email_change", row.id, query.get("redirect_to")); if (refused) return refused;
        pending.set(row.id, { to: body.email.toLowerCase(), yes: new Set() }); lastMail.delete(row.email); send(row.email, "email_change", row.id, query.get("redirect_to"));
      }
      return [200, out(userRow(`id = '${row.id}'`))];
    }
    const [area, factor, step] = where.split("/");
    if (area === "factors" && !factor && method === "POST") {
      if (factors(row.id).some((one) => one.friendly_name === (body.friendly_name || ""))) return bad(422, "mfa_factor_name_conflict", `A factor with the friendly name "${body.friendly_name || ""}" for this user already exists`);
      const id = crypto.randomUUID(), secret = base32(crypto.randomBytes(20)); psql(`insert into auth.mfa_factors(id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret) values ('${id}', '${row.id}', ${lit(body.friendly_name || "")}, 'totp', 'unverified', now(), now(), '${secret}');`);
      const uri = `otpauth://totp/${encodeURIComponent(body.issuer || "Terium")}:${encodeURIComponent(row.email)}?secret=${secret}`;
      return [200, { id, type: "totp", friendly_name: body.friendly_name || "", totp: { qr_code: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>`, secret, uri } }];
    }
    if (area === "factors" && factor) {
      const known = one(`select to_json(f) from auth.mfa_factors f where id::text = ${lit(factor)} and user_id = '${row.id}';`); if (!known) return bad(404, "mfa_factor_not_found", "Factor not found");
      if (method === "DELETE") { if (known.status === "verified" && held.aal !== "aal2") return bad(422, "insufficient_aal", "AAL2 required to unenroll verified factor"); psql(`delete from auth.mfa_factors where id = '${known.id}';`); return [200, { id: known.id }]; }
      if (step === "challenge") { const id = crypto.randomUUID(); asked.set(id, { factor: known.id, until: Date.now() + 5 * MINUTE }); return [200, { id, type: "totp", expires_at: Math.floor(Date.now() / 1000) + 300 }]; }
      if (step === "verify") {
        const challenge = asked.get(body.challenge_id); if (!challenge || challenge.factor !== known.id || challenge.until < Date.now()) return bad(422, "mfa_challenge_expired", "MFA challenge has expired, verify against another challenge or create a new challenge.");
        if (![-1, 0, 1].some((shift) => appCode(known.secret, Date.now() + shift * 30_000) === body.code)) return bad(422, "mfa_verification_failed", "Invalid TOTP code entered");
        asked.delete(body.challenge_id); if (known.status !== "verified") { psql(`update auth.mfa_factors set status = 'verified', updated_at = now() where id = '${known.id}';`); endAll(row.id, claims.session_id); }
        return [200, session(row, { id: claims.session_id, aal: "aal2", amr: [...held.amr, { method: "totp", timestamp: Math.floor(Date.now() / 1000) }], fresh: false })];
      }
    }
    return bad(404, "not_found", `the stand-in has no ${where}`);
  }
  return { answer, click, mail };
}
