import { useEffect, useMemo, useRef, useState } from "react";
import { Palette } from "lucide-react";
import { BookingFrame, BookingServiceChoices } from "./BookingFrame";
import { BrandColor, Picker } from "./DesignMixer";
import { LogoSpotPicker } from "./LogoSpotPicker";
import { bookingLogoFromFile } from "../lib/bookingLogo";
import { draftFromLook, finishLook, friendlyLookError, newDraft, type BookingLook, type BookingLookApi, type LookDraft } from "../lib/bookingLook";
import type { BookingService } from "../lib/bookingGateway";
import { colourThemeOptions, type LogoSpot } from "../lib/websiteBrief";
import { themeKeyFromLabel } from "../../supabase/functions/_shared/site-options.mjs";

// "Look of your page" on the booking screen: the website's design mixer for the booking page, with a live preview built from the real page frame. Nothing changes for visitors until Save.
const THEMES = colourThemeOptions.filter((theme) => theme.value !== "recommend").map((theme) => ({ ...theme, key: themeKeyFromLabel(theme.label) }));
const SAMPLE_SERVICES: BookingService[] = ["Your first service", "Your second service", "Your third service"].map((name, index) => ({ serviceKey: `sample-${index}`, name, durationMinutes: 30 * (index + 1), active: true }));
// The same choices as the website's mixer, in words that are true for a booking page (it has no photos and no menu).
const WORDS: Record<string, { label: string; hint: string }> = {
  split: { label: "Side by side", hint: "Your name on one side, the form on the other." },
  photo: { label: "Color blend", hint: "A soft blend of your colors fills the top." },
  block: { label: "Color block", hint: "Your name on a bold block of your main color." },
  type: { label: "Big words", hint: "Your name, huge." },
  tiles: { label: "Color tiles", hint: "A band of color on top of each service." },
};
const FIELDS = ["opening", "services", "fonts", "corners"] as const;

const COMPUTER_WIDTH = 1180;

function Preview({ look, name, intro, services, size }: { look: BookingLook; name: string; intro: string; services: BookingService[]; size: "phone" | "computer" }) {
  const shown = services.length > 0 ? services : SAMPLE_SERVICES;
  // "Computer" draws the page at a computer's width and shrinks it to fit the box, so side-by-side layouts look the way visitors will see them.
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!box.current) return;
    const watch = new ResizeObserver((entries) => setWidth(Math.round(entries[0].contentRect.width)));
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);
  const shrink = size === "computer" && width > 0 && width < COMPUTER_WIDTH ? { width: COMPUTER_WIDTH, zoom: width / COMPUTER_WIDTH } : undefined;
  // A picture of the page, not a second form: it cannot be clicked, reached with the keyboard or read twice by a screen reader. The box around it scrolls and has its own label.
  return (
    <div aria-label="Preview of your booking page" className="booking-look-preview" data-size={size} data-testid="booking-look-preview" ref={box} role="region" tabIndex={0}>
      <div aria-hidden="true" inert style={shrink}>
        <BookingFrame as="div" intro={intro} look={look} name={name || "Your business name"}>
          <div className="panel panel-wide booking-form">
            <p className="subtle">Pick a service and a time that works for you.</p>
            <BookingServiceChoices firstId="preview-service" name="preview-service" onPick={() => undefined} services={shown} value={shown[0].serviceKey} />
            <fieldset className="booking-times"><legend>Time on Tuesday</legend><div className="booking-slots">{["9:00 AM", "9:30 AM", "10:00 AM", "10:30 AM"].map((time, index) => <label className={index === 1 ? "booking-slot is-picked" : "booking-slot"} key={time}><span>{time}</span></label>)}</div></fieldset>
            <span className="auth-label"><span>Your name</span></span><input className="auth-input" readOnly value="" />
            <button className="wide-btn" type="button">Send request</button>
          </div>
        </BookingFrame>
      </div>
    </div>
  );
}

export function BookingLookCard({ api, name, intro, services }: { api: BookingLookApi; name: string; intro: string; services: BookingService[] }) {
  const [saved, setSaved] = useState<BookingLook | null>(null);
  const [website, setWebsite] = useState<BookingLook | null>(null);
  const [draft, setDraft] = useState<LookDraft>(newDraft);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [size, setSize] = useState<"phone" | "computer">(() => (window.innerWidth < 1000 ? "phone" : "computer"));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    api.load().then((found) => { if (!live) return; setSaved(found.look); setWebsite(found.website); if (found.look) setDraft(draftFromLook(found.look)); setState("ready"); }).catch(() => { if (live) setState("failed"); });
    return () => { live = false; };
  }, [api]);

  const look = useMemo(() => finishLook(draft, name), [draft, name]);
  const change = (next: Partial<LookDraft>) => { setMessage(""); setError(""); setDraft((current) => ({ ...current, ...next })); };
  const changed = JSON.stringify(look) !== JSON.stringify(saved);

  async function pickLogo(file: File | undefined) {
    if (!file) return;
    setBusy(true); setError(""); setMessage("");
    try { change({ logo: await bookingLogoFromFile(file) }); } catch (failure) { setError(failure instanceof Error ? failure.message : "That picture could not be used."); }
    setBusy(false);
  }
  async function save(next: BookingLook | null) {
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await api.save(next);
      setSaved(result); setDraft(result ? draftFromLook(result) : newDraft());
      setMessage(result ? "Saved. Your booking page has its new look." : "Your page is back to the standard look.");
    } catch (failure) { setError(friendlyLookError(failure instanceof Error ? failure.message : "")); }
    setBusy(false);
  }

  if (state !== "ready") return <section className="panel panel-wide"><h2><Palette size={18} /> Look of your page</h2><p className={state === "failed" ? "auth-error" : "subtle"} role="status">{state === "failed" ? "Your look could not be loaded right now. Your page still works. Please try again shortly." : "Loading..."}</p></section>;
  return (
    <section aria-labelledby="look-title" className="panel panel-wide booking-look-card" data-testid="booking-look">
      <div><h2 id="look-title"><Palette size={18} /> Look of your page</h2>
        <p className="subtle">Make your booking page look like your business. {saved ? "" : "It has the standard look now. "}Visitors see a change only after you save.</p></div>
      <div className="booking-look-columns">
      <div className="booking-look-choices">
      {website ? <button className="icon-btn booking-look-match" disabled={busy} onClick={() => change({ ...draftFromLook(website), logo: draft.logo })} type="button">Match my website</button> : null}

      <div aria-label="Color theme" className="website-look-modes booking-look-themes" role="radiogroup">
        <p className="subtle">Which colors feel like you?</p>
        {THEMES.map((theme) => (
          <label className={draft.theme_key === theme.key ? "look-mode active" : "look-mode"} key={theme.key}>
            <input checked={draft.theme_key === theme.key} disabled={busy} name="booking-theme" onChange={() => change({ theme_key: theme.key })} type="radio" value={theme.key} />
            <span><i aria-hidden="true">{theme.swatches.map((color) => <b key={color} style={{ background: color }} />)}</i><strong>{theme.label}</strong></span>
          </label>
        ))}
      </div>
      <BrandColor disabled={busy} onChange={(design) => change({ design })} subject="page" value={draft.design} />
      <div aria-label="Light or dark" className="website-look-modes" role="radiogroup">
        {(["light", "dark"] as const).map((mode) => (
          <label className={draft.color_mode === mode ? "look-mode active" : "look-mode"} key={mode}>
            <input checked={draft.color_mode === mode} disabled={busy} name="booking-mode" onChange={() => change({ color_mode: mode })} type="radio" value={mode} /><span><strong>{mode === "light" ? "Light page" : "Dark page"}</strong></span>
          </label>
        ))}
      </div>

      <div>
        <label className="auth-label" htmlFor="booking-logo"><span>Your logo (optional)</span></label>
        <input accept="image/png,image/jpeg,image/webp,image/svg+xml" className="auth-input" disabled={busy} id="booking-logo" onChange={(event) => { const input = event.currentTarget; void pickLogo(input.files?.[0]).then(() => { input.value = ""; }); }} type="file" />
        {draft.logo ? <button className="icon-btn" disabled={busy} onClick={() => change({ logo: "" })} type="button">Remove the logo</button> : null}
      </div>
      {draft.logo ? <>
        <LogoSpotPicker disabled={busy} hints={false} note="The preview shows it right away." onChange={(spot) => change({ logo_spot: spot })} value={draft.logo_spot as LogoSpot} />
        <Picker disabled={busy} field="logo_size" group="booking" onChange={(value) => change({ design: { ...draft.design, logo_size: value } })} value={draft.design.logo_size} />
      </> : null}
      {FIELDS.map((field) => <Picker disabled={busy} field={field} group="booking" key={field} words={WORDS} onChange={(value) => change({ design: { ...draft.design, [field]: value } })} title={field === "opening" ? "How should your page open?" : undefined} value={draft.design[field]} />)}
      </div>

      <div className="booking-look-side">
      <div className="booking-look-actions" role="group" aria-label="Preview size">
        {(["computer", "phone"] as const).map((option) => <button aria-pressed={size === option} className="icon-btn" key={option} onClick={() => setSize(option)} type="button">{option === "computer" ? "Computer" : "Phone"}</button>)}
      </div>
      <Preview intro={intro} look={look} name={name} services={services.filter((service) => service.active)} size={size} />
      </div>
      </div>

      {error ? <p className="auth-error" role="alert">{error}</p> : null}
      {message ? <p className="auth-success" role="status">{message}</p> : null}
      <div className="booking-look-actions">
        <button className="wide-btn" disabled={busy || !changed} onClick={() => void save(look)} type="button">{busy ? "Working..." : changed ? "Save this look" : "Saved"}</button>
        {saved ? <button className="icon-btn" disabled={busy} onClick={() => { if (window.confirm("Go back to the standard look? Your choices and logo are removed from your booking page.")) void save(null); }} type="button">Back to the standard look</button> : null}
      </div>
    </section>
  );
}
