// The Shield tab: turns what the database really recorded into a headline, tiles, checks and a list of what was stopped. Pure, no network.
// Honesty rules: a check that never ran is never shown as good, a number that could not be read is left out (never zero), and an old check is called old.

export type ShieldCheck = { ok: boolean; at: string; headers?: Record<string, boolean> };
export type ShieldStop = { form: string; reason: string; tries: number; at: string };
export type ShieldData = {
  url: string | null;
  watching: boolean;
  // null = not available (the reading function is not live yet, or it failed)
  totals: { passed: number; stopped: number } | null;
  stops: ShieldStop[];
  uptime: { passed: number; recovered: number; failed: number } | null;
  latest: Record<string, ShieldCheck>;
  // true = `latest` holds the newest result of every kind of check, so a missing one really has not run. false = only a few recent checks were read.
  complete: boolean;
  openAlerts: number;
  restore: { count: number; latestAt: string | null } | null;
  domain: { name: string; connected: boolean; locked: boolean } | null;
};

export type ShieldTone = "good" | "problem" | "waiting";
export type ShieldTile = { key: string; label: string; value: string; hint: string };
export type ShieldRow = { key: string; label: string; tone: ShieldTone; status: string; detail: string };
export type ShieldLogRow = { key: string; form: string; reason: string; tries: string; at: string };
export type ShieldView = { tone: ShieldTone; headline: string; detail: string; tiles: ShieldTile[]; rows: ShieldRow[]; log: ShieldLogRow[]; countsOn: boolean };

const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {});
const list = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.map(record) : []);
const count = (value: unknown) => { const n = Number(value); return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0; };
const time = (value: unknown) => (typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : "");
const number = (value: number) => value.toLocaleString("en-US");

function readDomain(value: unknown): ShieldData["domain"] {
  const row = record(value);
  const name = typeof row.name === "string" ? row.name : typeof row.domain_name === "string" ? row.domain_name : "";
  return name ? { name, connected: row.automation_state === "connected", locked: row.ssl_status === "active" } : null;
}

function readCheck(ok: unknown, at: unknown, headers: unknown): ShieldCheck | null {
  if (typeof ok !== "boolean" || !time(at)) return null;
  const flags = Object.entries(record(headers)).filter((entry): entry is [string, boolean] => typeof entry[1] === "boolean");
  return { ok, at: time(at), ...(flags.length ? { headers: Object.fromEntries(flags) } : {}) };
}

// From get_my_shield (migration 326).
export function shieldFromOverview(data: unknown): ShieldData | null {
  const row = record(data);
  if (!row.totals || !row.latest) return null;
  const totals = record(row.totals);
  const uptime = record(row.uptime);
  const restore = record(row.restore_points);
  const latest: ShieldData["latest"] = {};
  for (const [key, value] of Object.entries(record(row.latest))) {
    const check = readCheck(record(value).ok, record(value).at, record(value).headers);
    if (check) latest[key] = check;
  }
  return {
    url: typeof row.url === "string" ? row.url : null,
    watching: row.watching === true,
    totals: { passed: count(totals.passed), stopped: count(totals.trap) + count(totals.too_many) + count(totals.failed_check) },
    stops: list(row.stopped).map((stop) => ({ form: String(stop.form ?? ""), reason: String(stop.reason ?? ""), tries: count(stop.tries), at: time(stop.last_at) })).filter((stop) => stop.at && stop.tries > 0),
    uptime: row.uptime ? { passed: count(uptime.passed), recovered: count(uptime.recovered), failed: count(uptime.failed) } : null,
    latest,
    complete: true,
    openAlerts: count(row.open_alerts),
    restore: { count: count(restore.count), latestAt: time(restore.latest_at) || null },
    domain: readDomain(row.domain),
  };
}

// From what the portal can already read today (current_client_operational_health plus the client's own restore points and domain).
export function shieldFromHealth(health: unknown, restorePoints: { count: number; latestAt: string | null } | null, domain: unknown): ShieldData {
  const row = record(health);
  const latest: ShieldData["latest"] = {};
  for (const item of list(row.recent_checks)) { // newest first
    const key = String(item.task_type ?? "");
    if (!key || latest[key] || !["completed", "failed", "blocked"].includes(String(item.status))) continue;
    const result = record(item.result);
    const check = readCheck(item.status === "completed" && result.healthy !== false, item.checked_at, result.security_headers);
    if (check) latest[key] = check;
  }
  return {
    url: typeof row.production_url === "string" ? row.production_url : null,
    watching: row.maintenance_status === "active",
    totals: null, stops: [], uptime: null, latest, complete: false,
    openAlerts: count(row.open_alerts),
    restore: restorePoints,
    domain: readDomain(domain),
  };
}

const formNames: Record<string, string> = { contact: "Contact form", booking: "Booking page", order: "Store checkout", request: "Store request form" };
const reasonNames: Record<string, string> = {
  trap: "A bot filled in a hidden box that people never see",
  too_many: "Too many sends from one connection",
  failed_check: "Did not pass the person check",
};
const checkNames: Array<[string, string, string]> = [
  ["uptime_check", "Website is up", "We open your website through the day and night, like a visitor would."],
  ["ssl_check", "Secure lock (https)", "Visitors reach your website over a private, locked connection."],
  ["security_scan", "Browser safety rules", "Rules that tell browsers to refuse common tricks against your website."],
  ["form_test", "Forms on your website", "We check that your forms are still there and point to the right place."],
  ["backup_check", "Saved copy", "We check that the files of your website are still saved, and are the same version we last published."],
];
const staleAfterMs = 3 * 60 * 60 * 1000;

export function buildShieldView(data: ShieldData, nowMs: number, when: (iso: string) => string, allForms = false): ShieldView {
  const forms = allForms ? "forms" : "contact form"; // allForms: the form checker (src/lib/formGuard.ts) is on, so booking, order and request pages are counted too
  const { totals, uptime, latest } = data;
  const live = data.watching && Boolean(data.url);
  const up = latest.uptime_check;

  const rows: ShieldRow[] = [];
  for (const [key, label, detail] of checkNames) {
    const check = latest[key];
    if (!check) {
      if (live && data.complete) rows.push({ key, label, tone: "waiting", status: "Not checked yet", detail });
      continue;
    }
    const flags = Object.values(check.headers ?? {});
    const rules = flags.length ? ` ${flags.filter(Boolean).length} of ${flags.length} are on.` : "";
    rows.push({ key, label, tone: check.ok ? "good" : "problem", status: check.ok ? "Good" : "Needs a look", detail: `${detail}${rules} Checked ${when(check.at)}.` });
  }
  if (data.domain) {
    const { name, connected, locked } = data.domain;
    rows.push({ key: "domain", label: name, tone: connected && locked ? "good" : "waiting", status: connected && locked ? "Connected" : "Being set up", detail: connected && locked ? "Your own web address is connected and locked." : "Your web address is not fully connected yet. The Domain page shows the next step." });
  }

  const tiles: ShieldTile[] = [];
  if (totals) {
    tiles.push({ key: "stopped", label: "Stopped", value: number(totals.stopped), hint: `Bot and junk sends stopped on your ${forms} in the last 30 days.` });
    tiles.push({ key: "checked", label: "Let through", value: number(totals.passed), hint: allForms ? "Form sends that passed our checks in the last 30 days." : "Contact form sends that passed our checks in the last 30 days." });
  }
  const checks = uptime ? uptime.passed + uptime.failed : 0;
  if (uptime && checks > 0) {
    tiles.push({ key: "uptime", label: "Site checks passed", value: `${number(uptime.passed)} of ${number(checks)}`, hint: uptime.recovered > 0 ? `Last 30 days. ${number(uptime.recovered)} needed a second try.` : "Last 30 days." });
  }
  if (data.restore && data.restore.count > 0) {
    tiles.push({ key: "restore", label: "Version notes", value: number(data.restore.count), hint: `Notes of which version of your website was live, so we know what to go back to.${data.restore.latestAt ? ` Newest: ${when(data.restore.latestAt)}.` : ""}` });
  }

  const log = data.stops.map((stop, index) => ({
    key: `${stop.at}-${index}`,
    form: formNames[stop.form] ?? "Form",
    reason: reasonNames[stop.reason] ?? "Did not look like a real customer",
    tries: stop.tries === 1 ? "1 try" : `${number(stop.tries)} tries`,
    at: when(stop.at),
  }));

  const base = { tiles, rows, log, countsOn: totals !== null };
  const failing = rows.find((row) => row.tone === "problem");
  if (live && up && !up.ok) return { ...base, tone: "problem", headline: "Your website did not answer our last check.", detail: `Last checked ${when(up.at)}. We keep trying on our own and look into it if it does not come back.` };
  if (live && failing) return { ...base, tone: "problem", headline: `One check needs a look: ${failing.label.toLowerCase()}.`, detail: "Your website is still open to visitors. The list below shows what we found." };
  if (data.openAlerts > 0) return { ...base, tone: "problem", headline: "We are looking into something on your website.", detail: "You don't need to do anything. We will message you if we need you." };
  if (!live) return { ...base, tone: "waiting", headline: "Shield starts watching when your website goes live.", detail: totals && totals.stopped > 0 ? `Your ${forms} ${allForms ? "are" : "is"} already covered: ${number(totals.stopped)} junk ${totals.stopped === 1 ? "send was" : "sends were"} stopped in the last 30 days.` : "Until then there is no website to check." };
  if (!up) return { ...base, tone: "waiting", headline: "We are getting ready to watch your website.", detail: "The first check has not finished yet." };
  if (nowMs - Date.parse(up.at) > staleAfterMs) return { ...base, tone: "waiting", headline: "Our checks are running late.", detail: `Your website was up when we last looked, ${when(up.at)}.` };
  if (!totals) return { ...base, tone: "good", headline: "Your website is up.", detail: `Last checked ${when(up.at)}.` };
  return totals.stopped > 0
    ? { ...base, tone: "good", headline: `Your website is up, and we stopped ${number(totals.stopped)} junk ${totals.stopped === 1 ? "send" : "sends"}.`, detail: `In the last 30 days. Website last checked ${when(up.at)}.` }
    : { ...base, tone: "good", headline: allForms ? "Your website is up, and nothing needed stopping." : "Your website is up, and nothing needed stopping on your contact form.", detail: `In the last 30 days. Website last checked ${when(up.at)}.` };
}
