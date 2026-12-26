import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, MailCheck } from "lucide-react";
import {
  getProductFamily,
  getRequestedProductFamily,
  isPubliclySelectableFamily,
  productTiers,
  selfServeProductTiers,
  type ProductTierKey,
} from "../lib/productCatalog";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";
import { authBotCheck } from "../lib/botCheck";
import { authReason } from "../lib/authMessages";
import { rememberSignupEmail } from "../lib/signupEmail";
import { SignupTerms } from "../components/SignupTerms";
import { signupTermsData, signupTermsProblem, termsVersion } from "../lib/signupTerms";
import { referralCodeFromSearch, savePendingReferral } from "../lib/referralCode";

export function PortalSignup() {
  const searchParams = useMemo(() => new URLSearchParams(window.location.search), []);
  // A referral link (?ref=CODE) is remembered here and stored with the new account, so it still counts if the email is confirmed on another device.
  const referralCode = useMemo(() => referralCodeFromSearch(window.location.search), []);
  useEffect(() => { if (referralCode) savePendingReferral(referralCode); }, [referralCode]);
  const requestedFamily = useMemo(
    () => getRequestedProductFamily(searchParams.get("family")),
    [searchParams]
  );
  const selectedFamily = useMemo(
    () => getProductFamily(searchParams.get("family")),
    [searchParams]
  );
  const unavailableFamily =
    requestedFamily && !isPubliclySelectableFamily(requestedFamily) ? requestedFamily : null;

  const initialTier = searchParams.get("tier");
  const [selectedTier, setSelectedTier] = useState<ProductTierKey>(
    selfServeProductTiers.some((tier) => tier.key === initialTier)
      ? (initialTier as ProductTierKey)
      : "starter"
  );
  const [businessName, setBusinessName] = useState("");
  const [contactName, setContactName] = useState("");
  const [industry, setIndustry] = useState("");
  const [businessPhone, setBusinessPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (errorMessage) errorRef.current?.scrollIntoView?.({ block: "center", behavior: "smooth" }); }, [errorMessage]); // the message sits by the submit button; make sure a phone shows it
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [agreed, setAgreed] = useState(false);

  const tier = productTiers.find((item) => item.key === selectedTier) || productTiers[0];

  async function handleSignup(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmedBusinessName = businessName.trim();
    const trimmedContactName = contactName.trim();
    const trimmedIndustry = industry.trim();
    const trimmedEmail = email.trim();

    setStatusMessage("");
    setErrorMessage("");

    if (!isSupabaseConfigured || !supabase) {
      setErrorMessage("Account creation is temporarily unavailable. Please try again later.");
      return;
    }

    if (!trimmedBusinessName) {
      setErrorMessage("Enter your business name.");
      return;
    }

    if (!trimmedContactName) {
      setErrorMessage("Enter your name.");
      return;
    }

    if (trimmedIndustry.length < 2) {
      setErrorMessage("Enter what kind of business this is, for example plumbing, landscaping, or candles.");
      return;
    }

    if (!trimmedEmail || !password) {
      setErrorMessage("Enter your email and create a password.");
      return;
    }

    if (password.length < 10) {
      setErrorMessage("Password must be at least 10 characters.");
      return;
    }

    const termsProblem = signupTermsProblem(agreed);
    if (termsProblem) {
      setErrorMessage(termsProblem);
      return;
    }

    setIsSubmitting(true);

    const { error } = await supabase.auth.signUp({
      email: trimmedEmail,
      password,
      options: {
        ...(await authBotCheck()),
        emailRedirectTo: `${window.location.origin}/portal/login`,
        data: {
          business_name: trimmedBusinessName,
          contact_name: trimmedContactName,
          product_family_slug: selectedFamily.slug,
          product_tier_key: selectedTier,
          intake_industry: trimmedIndustry.slice(0, 120),
          intake_phone: businessPhone.trim().slice(0, 40),
          ...(referralCode ? { referral_code: referralCode } : {}),
          ...signupTermsData(agreed),
        },
      },
    });

    setIsSubmitting(false);

    if (error) {
      setErrorMessage(authReason(error, "We could not create the account right now. Check your details or try again shortly."));
      return;
    }

    setStatusMessage("Account created. Check your email to verify your account.");
    rememberSignupEmail(trimmedEmail);
    window.location.href = "/portal/check-email";
  }

  return (
    <main className="lux-home">
      <section className="premium-signup-shell">
        <a className="lux-btn lux-btn-secondary" href="/#pricing">
          <ArrowLeft size={15} />
          Back to the plans
        </a>

        <form className="lux-card premium-signup-card" onSubmit={handleSignup}>
          <h1 className="sr-only">Create your Terium Web client account</h1>
          {referralCode ? <div className="notice-card success" data-testid="referral-note" role="note"><strong>You were invited by a friend.</strong> Your referral code <strong>{referralCode}</strong> is saved and will be applied to your new account if the referral program is open.</div> : null}
          <div className="lux-section-head">
            <h2>Create your account</h2>
            <p>{selectedFamily.slug === "business" ? "This takes about a minute. Next you tell us about your business and watch your website take shape. You pay when you like what you see." : "This takes about a minute. Next you tell us what you need in a short form."}</p>
          </div>

          {unavailableFamily ? (
            <div className="notice-card">
              <strong>{unavailableFamily.name} is still in development.</strong>
              <p>Terium-Business is available now, so we switched you to a client-ready option.</p>
            </div>
          ) : null}

          <section aria-labelledby="signup-plan-title" className="premium-intake-box">
            <h2 id="signup-plan-title">1. Pick a plan</h2>
            <p className="subtle">You can change it later. <a href="/plans">Compare the plans</a></p>

            <div className="premium-tier-grid">
              {selfServeProductTiers.map((item) => {
                const isSelected = selectedTier === item.key;
                return (
                  <button
                    aria-pressed={isSelected}
                    className={`premium-tier-option ${isSelected ? "selected" : ""}`}
                    key={item.key}
                    onClick={() => setSelectedTier(item.key)}
                    type="button"
                  >
                    <span>{item.priceLabel}</span>
                    <strong>{item.name}</strong>
                    <small>{item.outcome}</small>
                  </button>
                );
              })}
            </div>
            <p className="subtle" data-testid="enterprise-by-request-note">
              {initialTier === "enterprise" ? "Enterprise is arranged by hand, so it cannot be picked here. " : "Need Enterprise? It is arranged by hand. "}
              <a href="/contact">Talk to us about Enterprise</a>.
            </p>
          </section>

          <section className="premium-intake-box">
            <h2>2. Tell us who you are</h2>
            <div className="premium-form-grid">
              <label>
                <span>Business name</span>
                <input autoComplete="organization" className="auth-input" onChange={(event) => setBusinessName(event.target.value)} placeholder="Smith Plumbing" type="text" value={businessName} />
              </label>

              <label>
                <span>Your name</span>
                <input autoComplete="name" className="auth-input" onChange={(event) => setContactName(event.target.value)} placeholder="John Smith" type="text" value={contactName} />
              </label>

              <label>
                <span>What kind of business is it?</span>
                <input className="auth-input" id="signup-industry" onChange={(event) => setIndustry(event.target.value)} placeholder="Plumbing, landscaping, granite, candles..." type="text" value={industry} />
              </label>

              <label>
                <span>Business phone (optional)</span>
                <input autoComplete="tel" className="auth-input" id="signup-phone" onChange={(event) => setBusinessPhone(event.target.value)} placeholder="(555) 123-4567" type="tel" value={businessPhone} />
              </label>

              <label>
                <span>Email</span>
                <input autoComplete="email" className="auth-input" id="signup-email" onChange={(event) => setEmail(event.target.value)} placeholder="client@example.com" type="email" value={email} />
              </label>

              <label>
                <span>Password</span>
                <input autoComplete="new-password" className="auth-input" id="signup-password" minLength={10} onChange={(event) => setPassword(event.target.value)} placeholder="At least 10 characters" type="password" value={password} />
              </label>
            </div>
          </section>

          {errorMessage ? <div className="auth-error" role="alert" ref={errorRef}>{errorMessage}</div> : null}
          {statusMessage ? <div className="auth-success" role="status">{statusMessage}</div> : null}

          <SignupTerms agreed={agreed} disabled={isSubmitting} onChange={setAgreed} />
          <button className="lux-btn lux-btn-primary auth-submit" disabled={isSubmitting} type="submit">
            {isSubmitting ? "Creating account..." : "Create my account"}
            <MailCheck size={18} />
          </button>

          <p className="auth-note">
            {tier.name}, {tier.priceLabel}. Creating an account costs nothing.{termsVersion() ? null : <> How we work and handle your data: <a href="/terms">Terms</a> and <a href="/privacy">Privacy</a>.</>}
          </p>
          <p className="auth-note">
            Already have an account? <a href="/portal/login">Log in</a>
          </p>
        </form>
      </section>
    </main>
  );
}
