import { useState, type ReactNode } from "react";
import { DEFAULT_SECTIONS, DESIGN_FIELDS, normalizeBrandColor, SCENE_CHOICES, SECTION_CHOICES, type DesignField, type SiteDesign } from "../../supabase/functions/_shared/design-mixer.mjs";

import poolPicture from "../assets/scenes/pool.webp";
import coffeePicture from "../assets/scenes/coffee.webp";
import treesPicture from "../assets/scenes/trees.webp";
import bubblesPicture from "../assets/scenes/bubbles.webp";
import silkPicture from "../assets/scenes/silk.webp";
import blueprintPicture from "../assets/scenes/blueprint.webp";
import carpaintPicture from "../assets/scenes/carpaint.webp";
import neonPicture from "../assets/scenes/neon.webp";
import coalsPicture from "../assets/scenes/coals.webp";

// The design mixer: every building block that makes one client's site look different from the next. Nothing here is required. What stays on "Mix it for me" is picked from the business name and
// trade by the same rule the builder uses, so the live preview already shows the mix the client will get. The drawings are plain shapes; nothing is loaded for them.
type MixerProps = { value: SiteDesign; onChange: (next: SiteDesign) => void; disabled?: boolean };

function Drawing({ field, choice }: { field: DesignField; choice: string }) {
  if (field === "logo_size") return null;
  if (field === "fonts") return <span aria-hidden="true" className={`mix-letters mix-letters-${choice}`}>Aa</span>;
  if (field === "corners") return <span aria-hidden="true" className={`mix-corner mix-corner-${choice}`}><i /><b /></span>;
  return (
    <span aria-hidden="true" className={`logo-spot-example mix-example mix-${field}-${choice}`}>
      {field === "opening"
        ? <><span className="ls-bar"><b /><b /></span><span className="ls-hero"><span className="ls-text"><u /><u /><s /></span>{choice === "split" || choice === "block" ? <i className="mix-panel" /> : null}</span></>
        : <span className="mix-services"><i /><i /><i /></span>}
    </span>
  );
}

export function Picker({ field, value, onChange, disabled, group = "website", title: ownTitle, words = {} }: { field: DesignField; value: string; onChange: (next: string) => void; disabled?: boolean; group?: string; title?: string; words?: Record<string, { label: string; hint: string }> }) {
  const { title: mixerTitle, options } = DESIGN_FIELDS[field];
  const title = ownTitle ?? mixerTitle;
  return (
    <div aria-label={title} className="website-look-modes design-mixer-field" data-testid={`design-${field}`} role="radiogroup">
      <p className="subtle">{title}</p>
      {[{ value: "", label: "Mix it for me", hint: "" }, ...options.map((option) => ({ ...option, ...words[option.value] }))].map((option) => (
        <label className={value === option.value ? "look-mode active" : "look-mode"} key={option.value}>
          <input checked={value === option.value} disabled={disabled} name={`${group}-design-${field}`} onChange={() => onChange(option.value)} type="radio" value={option.value} />
          <span>{option.value ? <Drawing choice={option.value} field={field} /> : null}<strong>{option.label}</strong>{option.hint ? <small>{option.hint}</small> : null}</span>
        </label>
      ))}
    </div>
  );
}

function SectionOrder({ value, onChange, disabled }: MixerProps) {
  const order = value.sections.length ? value.sections : [...DEFAULT_SECTIONS];
  const [moved, setMoved] = useState("");
  const labelOf = (section: string) => SECTION_CHOICES.find((choice) => choice.value === section)?.label ?? section;
  const move = (from: number, to: number) => {
    const next = [...order];
    next.splice(to, 0, ...next.splice(from, 1));
    onChange({ ...value, sections: next });
    setMoved(`${labelOf(order[from])} is now number ${to + 1} of ${order.length}.`);
  };
  return (
    <div className="design-mixer-sections" data-testid="design-sections">
      <p className="subtle">What comes first on your home page? Move a section up or down. Links and reviews only show when you have some. {value.sections.length ? "" : "Until you move one, we pick the order for you."}</p>
      <ol>
        {order.map((section, index) => (
          <li key={section}>
            <span>{labelOf(section)}</span>
            <button aria-label={`Move ${labelOf(section)} up`} className="icon-btn" disabled={disabled || index === 0} onClick={() => move(index, index - 1)} type="button">↑</button>
            <button aria-label={`Move ${labelOf(section)} down`} className="icon-btn" disabled={disabled || index === order.length - 1} onClick={() => move(index, index + 1)} type="button">↓</button>
          </li>
        ))}
      </ol>
      {value.sections.length ? <button className="icon-btn" disabled={disabled} onClick={() => { onChange({ ...value, sections: [] }); setMoved("We pick the order for you again."); }} type="button">Let us pick the order</button> : null}
      <p aria-live="polite" className="sr-only">{moved}</p>
    </div>
  );
}

// A moving picture behind the whole site, with the client's logo as part of it. Only when they pick one; it is never mixed in.
const SCENE_PICTURES: Record<string, string> = { pool: poolPicture, coffee: coffeePicture, trees: treesPicture, bubbles: bubblesPicture, silk: silkPicture, blueprint: blueprintPicture, carpaint: carpaintPicture, neon: neonPicture, coals: coalsPicture };
function ScenePicker({ value, onChange, disabled }: MixerProps) {
  const pick = (scene: string) => { const next = { ...value }; delete next.scene; onChange(scene ? { ...next, scene } : next); };
  return (
    <div aria-label="Moving background" className="website-look-modes design-mixer-field design-scenes" data-testid="design-scene" role="radiogroup">
      <p className="subtle">Want your site to move? Your own logo becomes part of the picture. It sets the page colors for you, and it stands still for visitors who turned motion off.</p>
      {[{ value: "", label: "No moving background", hint: "A calm page in the colors you pick." }, ...SCENE_CHOICES].map((option) => (
        <label className={(value.scene ?? "") === option.value ? "look-mode active" : "look-mode"} key={option.value}>
          <input checked={(value.scene ?? "") === option.value} disabled={disabled} name="website-design-scene" onChange={() => pick(option.value)} type="radio" value={option.value} />
          <span>{option.value ? <img alt="" height={150} loading="lazy" src={SCENE_PICTURES[option.value]} width={240} /> : null}<strong>{option.label}</strong><small>{option.hint}</small></span>
        </label>
      ))}
    </div>
  );
}

export function BrandColor({ value, onChange, disabled, subject = "site" }: MixerProps & { subject?: string }) {
  const [typed, setTyped] = useState(value.brand_color);
  const [last, setLast] = useState(value.brand_color);
  if (last !== value.brand_color) { setLast(value.brand_color); if (normalizeBrandColor(typed) !== value.brand_color) setTyped(value.brand_color); }
  const pick = (next: string) => { setTyped(next); onChange({ ...value, brand_color: normalizeBrandColor(next) }); };
  return (
    <div className="design-mixer-color" data-testid="design-brand-color">
      <p className="subtle" id="brand-color-help">My own brand color (optional). Pick your main color and we build the whole {subject} around it, with text that stays easy to read. It replaces the color theme.</p>
      <div>
        <input aria-label="Pick your brand color" disabled={disabled} onChange={(event) => pick(event.target.value)} type="color" value={value.brand_color || "#4d8bf5"} />
        <label>Color code<input aria-describedby="brand-color-help" autoComplete="off" disabled={disabled} maxLength={7} onChange={(event) => pick(event.target.value)} placeholder="#1f7a4d" spellCheck={false} type="text" value={typed} /></label>
        {value.brand_color ? <button className="icon-btn" disabled={disabled} onClick={() => pick("")} type="button">Use the color theme instead</button> : null}
      </div>
      {typed.trim() && !value.brand_color ? <p className="subtle" role="status">A color code looks like #1f7a4d.</p> : null}
    </div>
  );
}

// Keeps the Style step short: optional choices stay folded until someone wants them. The line says how many are already made, so nothing hides silently.
export function FoldOut({ title, chosen, children }: { title: string; chosen: number; children: ReactNode }) {
  return (
    <details className="design-fold">
      <summary><span>{title}</span><small>{chosen ? `${chosen} chosen` : "Optional, we pick for you"}</small></summary>
      {children}
    </details>
  );
}

export function DesignMixer({ value, onChange, disabled }: MixerProps) {
  const field = (name: DesignField) => <Picker disabled={disabled} field={name} onChange={(next) => onChange({ ...value, [name]: next })} value={value[name]} />;
  const count = (...names: DesignField[]) => names.filter((name) => value[name]).length;
  return (
    <div className="design-mixer" data-testid="design-mixer">
      <FoldOut chosen={value.scene ? 1 : 0} title={`A moving background, ${SCENE_CHOICES.length} to pick from`}>
        <ScenePicker disabled={disabled} onChange={onChange} value={value} />
      </FoldOut>
      <BrandColor disabled={disabled} onChange={onChange} value={value} />
      <FoldOut chosen={count("logo_size", "opening", "services")} title="Layout: logo size, page opening, services">
        {field("logo_size")}
        {field("opening")}
        {field("services")}
      </FoldOut>
      <FoldOut chosen={count("fonts", "corners") + (value.sections.length ? 1 : 0)} title="Lettering, corners and section order">
        {field("fonts")}
        {field("corners")}
        <SectionOrder disabled={disabled} onChange={onChange} value={value} />
      </FoldOut>
    </div>
  );
}
