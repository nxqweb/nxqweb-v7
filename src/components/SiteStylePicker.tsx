import { siteStyleOptions, type SiteStyle } from "../lib/websiteBrief";

// "What style should your site have?" One tile per style, each with a small drawn example of that layout so the client can SEE the difference before choosing.
// The drawings are plain shapes (no pictures, nothing loaded), so they work offline.
function Example({ style }: { style: SiteStyle }) {
  return (
    <span aria-hidden="true" className={`logo-spot-example site-style-example site-style-${style}`}>
      <span className="ls-bar"><i className="ss-mark" /><b /><b /></span>
      <span className="ls-hero">
        {style === "signature" ? <em className="ss-pill" /> : null}
        <span className="ls-text"><u /><u /><s /></span>
        {style === "modern" ? <i className="ss-card" /> : <em className="ss-button" />}
      </span>
    </span>
  );
}

export function SiteStylePicker({ value, onChange, disabled }: { value: SiteStyle; onChange: (next: SiteStyle) => void; disabled?: boolean }) {
  return (
    <div className="website-look-modes site-style-picker" role="radiogroup" aria-label="Website style" data-testid="site-style">
      <p className="subtle">What overall style do you want? You can change this later.</p>
      {siteStyleOptions.map((option) => (
        <label className={value === option.value ? "look-mode active" : "look-mode"} key={option.value}>
          <input checked={value === option.value} disabled={disabled} name="website-site-style" onChange={() => onChange(option.value)} type="radio" value={option.value} />
          <span><Example style={option.value} /><strong>{option.label}</strong><small>{option.hint}</small></span>
        </label>
      ))}
    </div>
  );
}
