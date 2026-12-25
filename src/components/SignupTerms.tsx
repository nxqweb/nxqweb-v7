import { termsVersion } from "../lib/signupTerms";

const page = (href: string, label: string) => <a href={href} rel="noopener noreferrer" style={{ textDecoration: "underline" }} target="_blank">{label}</a>;

// Right above the sign-up button. While the pages are still a draft (legalReviewComplete) it only links to them; after that the box must be ticked, and draft 74 writes down what was agreed to and when.
export function SignupTerms({ agreed, disabled = false, onChange, version = termsVersion() }: { agreed: boolean; disabled?: boolean; onChange: (agreed: boolean) => void; version?: string }) {
  if (!version) return <p className="subtle" data-testid="signup-terms">Read our {page("/terms", "Terms of Service")} and {page("/privacy", "Privacy Policy")}.</p>;
  return (
    <label className="settings-card assistant-switch" data-testid="signup-terms">
      <span>I agree to the {page("/terms", "Terms of Service")} and the {page("/privacy", "Privacy Policy")}.</span>
      <input checked={agreed} disabled={disabled} onChange={(event) => onChange(event.target.checked)} required type="checkbox" />
    </label>
  );
}
