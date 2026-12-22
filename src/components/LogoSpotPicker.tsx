import { logoSpotOptions, type LogoSpot } from "../lib/websiteBrief";

// "Where should your logo go?" One tile per spot, each with a small drawn example of that layout so the client can SEE the difference before choosing.
// The drawings are plain shapes (no pictures, nothing loaded), so they work offline and cannot show a wrong logo.
function Example({ spot }: { spot: LogoSpot }) {
  return (
    <span aria-hidden="true" className={`logo-spot-example logo-spot-${spot}`}>
      <span className="ls-bar">{spot === "footer" ? null : <i className="ls-logo-small" />}<b /><b /></span>
      <span className="ls-hero">
        {spot === "opening_left" ? <i className="ls-logo-panel" /> : null}
        {spot === "behind" ? <i className="ls-logo-faded" /> : null}
        {spot === "centered" ? <i className="ls-logo-centered" /> : null}
        <span className="ls-text"><u /><u /><s /></span>
        {spot === "header_panel" ? <i className="ls-logo-panel" /> : null}
      </span>
      {spot === "footer" ? <span className="ls-foot"><i /></span> : null}
      {spot === "badge" ? <i className="ls-logo-badge" /> : null}
    </span>
  );
}

export function LogoSpotPicker({ value, onChange, disabled, note = "Upload the logo itself in the logo and background box in step 4. If you do not upload one, this choice does nothing.", hints = true }: { value: LogoSpot; onChange: (next: LogoSpot) => void; disabled?: boolean; note?: string; hints?: boolean }) {
  return (
    <div className="website-look-modes logo-spot-picker" role="radiogroup" aria-label="Where your logo goes" data-testid="logo-spot">
      <p className="subtle">Where should your logo go? {note}</p>
      {logoSpotOptions.map((option) => (
        <label className={value === option.value ? "look-mode active" : "look-mode"} key={option.value}>
          <input checked={value === option.value} disabled={disabled} name="website-logo-spot" onChange={() => onChange(option.value)} type="radio" value={option.value} />
          <span>{option.value === "mix" ? null : <Example spot={option.value} />}<strong>{option.label}</strong>{hints ? <small>{option.hint}</small> : null}</span>
        </label>
      ))}
    </div>
  );
}
