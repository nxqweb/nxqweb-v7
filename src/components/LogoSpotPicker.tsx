import { logoSpotOptions, type LogoSpot } from "../lib/websiteBrief";

// "Where should your logo go?" One tile per spot, each with a small drawn example of that layout so the client can SEE the difference before choosing.
// The drawings are plain shapes (no pictures, nothing loaded), so they work offline and cannot show a wrong logo.
function Example({ spot }: { spot: LogoSpot }) {
  return (
    <span aria-hidden="true" className={`logo-spot-example logo-spot-${spot}`}>
      <span className="ls-bar"><i className="ls-logo-small" /><b /><b /></span>
      <span className="ls-hero">
        {spot === "behind" ? <i className="ls-logo-faded" /> : null}
        {spot === "centered" ? <i className="ls-logo-centered" /> : null}
        <span className="ls-text"><u /><u /><s /></span>
        {spot === "header_panel" ? <i className="ls-logo-panel" /> : null}
      </span>
    </span>
  );
}

export function LogoSpotPicker({ value, onChange, disabled }: { value: LogoSpot; onChange: (next: LogoSpot) => void; disabled?: boolean }) {
  return (
    <div className="website-look-modes logo-spot-picker" role="radiogroup" aria-label="Where your logo goes" data-testid="logo-spot">
      <p className="subtle">Where should your logo go? Upload the logo itself in the logo and background box in step 4. If you do not upload one, this choice does nothing.</p>
      {logoSpotOptions.map((option) => (
        <label className={value === option.value ? "look-mode active" : "look-mode"} key={option.value}>
          <input checked={value === option.value} disabled={disabled} name="website-logo-spot" onChange={() => onChange(option.value)} type="radio" value={option.value} />
          <span><Example spot={option.value} /><strong>{option.label}</strong><small>{option.hint}</small></span>
        </label>
      ))}
    </div>
  );
}
