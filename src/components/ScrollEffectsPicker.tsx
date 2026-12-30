import { scrollEffectsOptions, type ScrollEffects } from "../lib/websiteBrief";

// "Should sections animate in as people scroll?" Plain radio tiles, no pictures loaded.
export function ScrollEffectsPicker({ value, onChange, disabled }: { value: ScrollEffects; onChange: (next: ScrollEffects) => void; disabled?: boolean }) {
  return (
    <div className="website-look-modes scroll-effects-picker" role="radiogroup" aria-label="Scroll effects" data-testid="scroll-effects">
      <p className="subtle">Should sections animate in as visitors scroll?</p>
      {scrollEffectsOptions.map((option) => (
        <label className={value === option.value ? "look-mode active" : "look-mode"} key={option.value}>
          <input checked={value === option.value} disabled={disabled} name="website-scroll-effects" onChange={() => onChange(option.value)} type="radio" value={option.value} />
          <span><strong>{option.label}</strong><small>{option.hint}</small></span>
        </label>
      ))}
    </div>
  );
}
