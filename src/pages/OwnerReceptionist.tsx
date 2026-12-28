import { useCallback, useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { OwnerPhoneSetup } from "../components/receptionist/OwnerPhoneSetup";
import { phoneSetupOn } from "../lib/receptionistPhoneSetup";
import { supabase } from "../lib/supabaseClient";
import { normalizePhone } from "../lib/receptionist";
import { capProblem, eligibleForReceptionist, maskNumber, needsAttention, perCallProblem, summarizeHealth, type OwnerCall, type OwnerClient, type OwnerLedgerRow } from "../lib/receptionistOwner";
import { everyRow } from "../lib/everyRow";

// Owner view of the AI receptionist: the global switch, which clients may use it and how many minutes, and call health. Not linked from anywhere until migration 306 is applied;
// before that every read fails and the page says so. Nothing here places a call. Switching things ON is the owner's own decision.
type Raw = Record<string, unknown>;
type ClientSetting = { clientId: string; ownerAllowed: boolean; enabled: boolean; cap: number; perCall: number };
type NumberRow = { clientId: string; phone: string; status: string };

export function OwnerReceptionist() {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [globalOn, setGlobalOn] = useState(false);
  const [clients, setClients] = useState<OwnerClient[]>([]);
  const [settings, setSettings] = useState<ClientSetting[]>([]);
  const [numbers, setNumbers] = useState<NumberRow[]>([]);
  const [calls, setCalls] = useState<OwnerCall[]>([]);
  const [ledger, setLedger] = useState<OwnerLedgerRow[]>([]);
  const [pick, setPick] = useState(""); const [cap, setCap] = useState(""); const [perCall, setPerCall] = useState("300"); const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false); const [message, setMessage] = useState(""); const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!supabase) { setFailed(true); return; }
    try {
      const [g, c, s, n, k, l] = await Promise.all([
        supabase.from("receptionist_global_settings").select("enabled").maybeSingle(),
        everyRow((from, to) => supabase!.from("clients").select("id, business_name, status, qa_only").order("business_name").order("id").range(from, to)),
        everyRow((from, to) => supabase!.from("receptionist_settings").select("client_id, owner_allowed, enabled, monthly_minute_cap, per_call_limit_seconds").order("client_id").range(from, to)),
        supabase.from("receptionist_numbers").select("client_id, phone_e164, status"),
        supabase.from("receptionist_calls").select("client_id, status, outcome, started_at, billed_minutes").order("started_at", { ascending: false }).limit(500),
        supabase.from("receptionist_minutes_ledger").select("client_id, month, minutes_billed").gte("month", `${new Date().toISOString().slice(0, 7)}-01`),
      ]);
      if ([g, c, s, n, k, l].some((r) => r.error)) { setFailed(true); return; }
      setGlobalOn((g.data as Raw | null)?.enabled === true);
      setClients(((c.data as Raw[]) ?? []).map((r) => ({ id: String(r.id), businessName: String(r.business_name ?? ""), status: String(r.status ?? ""), qaOnly: r.qa_only === true })));
      setSettings(((s.data as Raw[]) ?? []).map((r) => ({ clientId: String(r.client_id), ownerAllowed: r.owner_allowed === true, enabled: r.enabled === true, cap: Number(r.monthly_minute_cap) || 0, perCall: Number(r.per_call_limit_seconds) || 300 })));
      setNumbers(((n.data as Raw[]) ?? []).map((r) => ({ clientId: String(r.client_id), phone: String(r.phone_e164), status: String(r.status) })));
      setCalls(((k.data as Raw[]) ?? []).map((r) => ({ clientId: String(r.client_id), status: String(r.status), outcome: typeof r.outcome === "string" ? r.outcome : null, startedAt: String(r.started_at), billedMinutes: typeof r.billed_minutes === "number" ? r.billed_minutes : null })));
      setLedger(((l.data as Raw[]) ?? []).map((r) => ({ clientId: String(r.client_id), month: String(r.month), minutesBilled: Number(r.minutes_billed) || 0 })));
      setFailed(false); setLoaded(true);
    } catch { setFailed(true); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function call(name: string, args: Record<string, unknown>, done: string) {
    if (!supabase || busy) return;
    setBusy(true); setError(""); setMessage("");
    const result = await supabase.rpc(name, args);
    if (result.error) setError("That did not work. Nothing was changed."); else { setMessage(done); await load(); }
    setBusy(false);
  }
  const summary = summarizeHealth(calls, ledger, new Date());
  const name = (id: string) => clients.find((client) => client.id === id)?.businessName || "Unknown";
  const eligible = clients.filter(eligibleForReceptionist);
  const capError = cap ? capProblem(cap) : ""; const perCallError = perCallProblem(perCall); const phoneOk = !phone.trim() || !!normalizePhone(phone);

  return (
    <main className="nxq-page"><section className="portal-shell">
      <div className="portal-header">
        <div><p className="eyebrow">Owner</p><h1>AI receptionist</h1><p className="subtle">Health, who may use it, and the minute limits. Every layer fails closed; nothing here places a call.</p></div>
        <div className="stat-card"><a className="wide-btn" href="/owner"><ArrowLeft size={16} /> Back to owner</a></div>
      </div>
      {failed ? <div className="auth-error" role="alert" data-testid="owner-receptionist-failed">The receptionist tables are not available. This is expected until migration 306 is applied.</div> : null}
      <div aria-live="polite">{message ? <div className="auth-success" role="status">{message}</div> : null}</div>
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      {loaded && !failed ? (
        <>
          <section className="panel panel-wide" aria-labelledby="orx-health">
            <h2 id="orx-health">Health</h2>
            <ul className="assistant-list" data-testid="owner-receptionist-health">
              <li>Calls today: {summary.callsToday}. This month: {summary.callsThisMonth}. Minutes billed this month: {summary.minutesThisMonth}.</li>
              <li>Not answered (blocked): {summary.blocked}. Failed: {summary.failed}. Ended unexpectedly: {summary.unknownEnd}. In progress: {summary.stillActive}.</li>
            </ul>
            {needsAttention(summary).map((item) => <div className="notice-card warning" key={item} role="alert">{item}</div>)}
            <p className="subtle">Counts cover the latest 500 calls.</p>
          </section>
          <section className="panel panel-wide" aria-labelledby="orx-global">
            <h2 id="orx-global">Master switch</h2>
            <p>{globalOn ? "ON: allowed clients can be answered." : "OFF: no call is answered by the assistant, whatever the client settings say."}</p>
            <button className="wide-btn" disabled={busy} onClick={() => { if (!globalOn || window.confirm("Turn the receptionist OFF for every client?")) void call("owner_set_receptionist_global", { target_enabled: !globalOn }, globalOn ? "Master switch is OFF." : "Master switch is ON."); }} type="button">{globalOn ? "Turn OFF for everyone" : "Turn ON"}</button>
          </section>
          {phoneSetupOn ? <OwnerPhoneSetup /> : null}
          <section className="panel panel-wide" aria-labelledby="orx-clients">
            <h2 id="orx-clients">Clients</h2>
            <form onSubmit={(event) => { event.preventDefault(); if (!pick || capError || perCallError) return; void call("owner_set_receptionist_client", { target_client_id: pick, target_owner_allowed: true, target_monthly_cap: Number(cap || 0), target_per_call_seconds: Number(perCall) }, "Saved."); }}>
              <label className="auth-label" htmlFor="orx-pick">Business</label>
              <select className="auth-input" id="orx-pick" onChange={(event) => setPick(event.target.value)} value={pick}><option value="">Choose a business</option>{eligible.map((client) => <option key={client.id} value={client.id}>{client.businessName}</option>)}</select>
              <label className="auth-label" htmlFor="orx-cap">Minutes per month (hard stop)</label>
              <input className="auth-input" id="orx-cap" inputMode="numeric" onChange={(event) => setCap(event.target.value)} value={cap} />
              {capError ? <p className="auth-error" role="alert">{capError}</p> : null}
              <label className="auth-label" htmlFor="orx-percall">Longest single call (seconds)</label>
              <input className="auth-input" id="orx-percall" inputMode="numeric" onChange={(event) => setPerCall(event.target.value)} value={perCall} />
              {perCallError ? <p className="auth-error" role="alert">{perCallError}</p> : null}
              <button className="wide-btn" disabled={busy || !pick || !!capError || !!perCallError || !cap} type="submit">Allow this business and save the limits</button>
            </form>
            <ul className="assistant-list">
              {settings.map((row) => (
                <li className="settings-card" key={row.clientId}>
                  <strong>{name(row.clientId)}</strong> <span className="subtle">{row.ownerAllowed ? "allowed" : "not allowed"}, {row.enabled ? "client has it on" : "client has it off"}, {row.cap} min/month, {row.perCall}s per call</span>
                  {numbers.filter((number) => number.clientId === row.clientId).map((number) => <p className="subtle" key={number.phone}>Number {maskNumber(number.phone)} ({number.status})</p>)}
                  {row.ownerAllowed ? <button aria-label={`Stop allowing ${name(row.clientId)}`} className="icon-btn" disabled={busy} onClick={() => void call("owner_set_receptionist_client", { target_client_id: row.clientId, target_owner_allowed: false }, "Saved. That business is switched off.")} type="button">Stop allowing</button> : null}
                </li>
              ))}
            </ul>
            <form onSubmit={(event) => { event.preventDefault(); const number = normalizePhone(phone); if (!pick || !number) return; void call("owner_set_receptionist_number", { target_client_id: pick, target_number: number, target_active: true }, "Number saved."); }}>
              <label className="auth-label" htmlFor="orx-phone">Business number the callers dial (for the business chosen above)</label>
              <input className="auth-input" id="orx-phone" inputMode="tel" onChange={(event) => setPhone(event.target.value)} value={phone} />
              {!phoneOk ? <p className="auth-error" role="alert">That does not look like a phone number.</p> : null}
              <button className="wide-btn" disabled={busy || !pick || !phone.trim() || !phoneOk} type="submit">Save the number</button>
            </form>
          </section>
        </>
      ) : null}
    </section></main>
  );
}
