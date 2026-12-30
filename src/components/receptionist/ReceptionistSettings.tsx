import { useEffect, useRef, useState } from "react";
import {
  ASK_CHOICES, canTurnOn, checkOptionsInput, checkSettingsInput, greetingPreview, normalizePhone, paceSentence, parseKeywords, RETENTION_CHOICES, statusSentence, usageView,
  type AskKey, type ReceptionistGateway, type ReceptionistState,
} from "../../lib/receptionist";
import { SavingWords } from "./SavingWords";
import { useSaving } from "./useSaving";

type Form = { name: string; handoff: string; line: string; keywords: string; ask: AskKey[]; limit: string; days: number; spam: boolean };
const formOf = ({ settings: s }: ReceptionistState): Form => ({ name: s.greetingName, handoff: s.handoffNumber, line: s.businessLine, keywords: s.urgentKeywords.join(", "), ask: s.askFor, limit: s.minuteLimit === null ? "" : String(s.minuteLimit), days: s.retentionDays, spam: s.blockSpam });

export function ReceptionistSettings({ gateway, state, onChanged, onSetup }: { gateway: ReceptionistGateway; state: ReceptionistState; onChanged: () => Promise<boolean>; onSetup: () => void }) {
  const { settings, usage } = state;
  const [form, setForm] = useState<Form>(() => formOf(state));
  const [problems, setProblems] = useState<string[]>([]);
  const [preview, setPreview] = useState("");
  const dirty = useRef(false);
  const { busy, notice, error, run } = useSaving();
  // Fresh settings fill the form, but never over something the person is typing.
  useEffect(() => { if (!dirty.current) setForm(formOf(state)); }, [state]);
  const set = (change: Partial<Form>) => { dirty.current = true; setForm((old) => ({ ...old, ...change })); };
  const meter = usageView(usage);

  // The switch saves ONLY on/off; text typed below is not saved by accident.
  async function setEnabled(enabled: boolean) {
    if (await run(() => gateway.save({ enabled, greetingName: null, handoffNumber: null, urgentKeywords: null }), enabled ? "Saved. Your phone assistant is on." : "Saved. Your phone assistant is off.")) await onChanged();
  }
  async function saveAll() {
    const words = parseKeywords(form.keywords);
    const found = [...checkSettingsInput({ greetingName: form.name, handoffNumber: form.handoff, keywords: words }), ...checkOptionsInput({ businessLine: form.line, handoffNumber: form.handoff, minuteLimit: form.limit })];
    setProblems(found);
    if (found.length > 0) return;
    const line = normalizePhone(form.line);
    const ok = await run(async () => {
      // The business number goes first when it changes, so the check on the hand-off number already knows it. When the two trade places the database says no, in plain words.
      const first = await gateway.saveOptions({ businessLine: line, askFor: form.ask, minuteLimit: form.limit.trim() ? Number(form.limit) : null, retentionDays: form.days, blockSpam: form.spam });
      return first.ok ? gateway.save({ enabled: null, greetingName: form.name.trim(), handoffNumber: normalizePhone(form.handoff), urgentKeywords: words }) : first;
    }, "Saved. Your details are updated.");
    if (ok) { dirty.current = false; await onChanged(); }
  }
  return (
    <>
      <section className="panel panel-wide" aria-labelledby="receptionist-usage-title">
        <h2 id="receptionist-usage-title">Usage</h2>
        <p>{statusSentence(settings, usage)}</p>
        <label className="settings-card assistant-switch">
          <span>Turn the phone assistant on</span>
          <input checked={settings.enabled} disabled={busy || (!settings.enabled && !canTurnOn(settings))} onChange={(event) => void setEnabled(event.target.checked)} type="checkbox" />
        </label>
        <div className="usage-meter" data-level={meter.level} data-testid="receptionist-usage">
          <progress aria-label="Minutes used this month" max={100} value={meter.percent} />
          <p className="subtle">{meter.label}. Calls this month: {usage.callsThisMonth}. {paceSentence(usage, new Date())}</p>
          <p className="subtle">Each call counts in whole minutes, rounded up. Spam, and calls under 15 seconds where nobody left anything, use no minutes.</p>
        </div>
        <SavingWords error={error} notice={notice} />
      </section>
      <section className="panel panel-wide" aria-labelledby="receptionist-details-title">
        <h2 id="receptionist-details-title">Settings</h2>
        <p>What it does, your opening hours and what it stays away from are in the setup steps. <button className="icon-btn" onClick={onSetup} type="button">Open the setup steps</button></p>
        <form onSubmit={(event) => { event.preventDefault(); void saveAll(); }}>
          <fieldset className="assistant-fieldset" disabled={busy || !settings.exists}>
            <label className="auth-label" htmlFor="receptionist-name">The business name the assistant says <small>(up to 80 characters)</small></label>
            <input className="auth-input" id="receptionist-name" maxLength={80} onChange={(event) => set({ name: event.target.value })} value={form.name} />
            <label className="auth-label" htmlFor="receptionist-line">Your business number <small>(the one customers dial)</small></label>
            <input autoComplete="tel" className="auth-input" id="receptionist-line" inputMode="tel" onChange={(event) => set({ line: event.target.value })} placeholder="(555) 123-4567" value={form.line} />
            <label className="auth-label" htmlFor="receptionist-handoff">The number to pass calls to <small>(a person who can pick up, not your business number)</small></label>
            <input autoComplete="tel" className="auth-input" id="receptionist-handoff" inputMode="tel" onChange={(event) => set({ handoff: event.target.value })} placeholder="(555) 987-6543" value={form.handoff} />
            <label className="auth-label" htmlFor="receptionist-keywords">Urgent words <small>(optional, separate with commas; the call is passed to a person right away)</small></label>
            <input className="auth-input" id="receptionist-keywords" onChange={(event) => set({ keywords: event.target.value })} placeholder="burst pipe, flooding" value={form.keywords} />
            <fieldset className="receptionist-asks">
              <legend className="auth-label">What else should it ask? <small>(it always asks for the name, the number and the reason)</small></legend>
              {ASK_CHOICES.map(({ key, label }) => <label key={key}><input checked={form.ask.includes(key)} onChange={(event) => set({ ask: event.target.checked ? [...form.ask, key] : form.ask.filter((item) => item !== key) })} type="checkbox" /> {label}</label>)}
            </fieldset>
            <label className="auth-label" htmlFor="receptionist-limit">Stop after this many minutes a month <small>(optional, lower than your {usage.planMinutes || settings.monthlyMinuteCap})</small></label>
            <input className="auth-input" id="receptionist-limit" inputMode="numeric" onChange={(event) => set({ limit: event.target.value })} placeholder="Use all my minutes" value={form.limit} />
            <label className="auth-label" htmlFor="receptionist-days">Delete what was said after</label>
            <select className="auth-input" id="receptionist-days" onChange={(event) => set({ days: Number(event.target.value) })} value={form.days}>
              {[...new Set([...RETENTION_CHOICES, form.days])].sort((a, b) => a - b).map((days) => <option key={days} value={days}>{days} days</option>)}
            </select>
            <label className="settings-card"><span>Do not answer calls the phone company marks as spam</span><input checked={form.spam} onChange={(event) => set({ spam: event.target.checked })} type="checkbox" /></label>
            {problems.length > 0 ? <div className="auth-error" role="alert" data-testid="receptionist-problems"><ul>{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul></div> : null}
            <button className="wide-btn" type="submit">{busy ? "Saving..." : "Save my settings"}</button>
          </fieldset>
        </form>
        <h3>Hear the opening</h3>
        <p className="subtle">This only shows the words. It does not place a call.</p>
        <button className="icon-btn" onClick={() => setPreview(greetingPreview(form.name))} type="button">Show the opening</button>
        <div aria-live="polite">{preview ? <div className="notice-card" data-testid="receptionist-preview"><p>{preview}</p><p className="subtle">The first sentence about being an AI cannot be turned off.</p></div> : null}</div>
      </section>
      <section className="panel panel-wide" aria-labelledby="receptionist-how-title">
        <h2 id="receptionist-how-title">How it works</h2>
        <div data-testid="receptionist-explainer">
          <p>When a customer calls, the assistant says right away that it is an AI and that the call may be recorded or transcribed. It answers only from what you wrote in <a href="/client/assistant">My assistant</a>, never gives prices
            or advice, and takes the caller's name, number and reason. If it is unsure, or the caller asks for a person, it passes the call to your number, once.</p>
          <p>It ends a call by itself when nobody speaks, when the same words keep coming back, or when another machine is on the line.</p>
        </div>
      </section>
    </>
  );
}
