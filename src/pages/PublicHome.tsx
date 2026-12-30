import { useEffect } from "react";
import { ArrowRight } from "lucide-react";
import { BrandLogo } from "../components/BrandLogo";
import { FoundingClientProgram } from "../components/FoundingClientProgram";
import { PortalPreviewDemo } from "../components/PortalPreviewDemo";
import { ReceptionistSoonBar } from "../components/ProductFamilySignupSelector";
import { SecurityBand } from "../components/SecurityBand";
import { TrustedBy } from "../components/TrustedBy";
import { productTiers } from "../lib/productCatalog";
import {
  useCountUp,
  usePremiumRoot,
  useProcessLine,
  useScrollReveal,
  usePointerSpotlight,
} from "../lib/premiumMotion";
import { usePageWipe } from "../lib/usePageWipe";
import { webLinkOn } from "../lib/webLinkConfig";
import { websiteCheckOn } from "../lib/websiteCheckConfig";
import { HelpTerm } from "../components/HelpTerm";
import { PublicFooterLinks } from "../components/PublicFooterLinks";

const comparisonRows = [
  { label: "Premium managed website", starter: "Included", growth: "Included", intelligence: "Included", enterprise: "Included" },
  { label: "Search setup (SEO)", help: "seo" as const, starter: "Included", growth: "Adds a page per service you describe", intelligence: "Same as Growth", enterprise: "Custom" },
  { label: "Lead + conversion focus", help: "conversion" as const, starter: "Core", growth: "Expanded", intelligence: "Advanced", enterprise: "Custom" },
  { label: "Behavior analytics", help: "analytics" as const, starter: "—", growth: "Page, click + scroll summaries", intelligence: "Adds heat-point tracking (with consent)", enterprise: "Custom" },
  { label: "Ongoing optimization", starter: "Maintenance", growth: "Monthly", intelligence: "Monthly review", enterprise: "Custom cadence" },
  { label: "Multi-location scale", starter: "—", growth: "—", intelligence: "—", enterprise: "Available" },
];

// What the client gets, told once: from the first page to the care after launch.
const lifecycle = [
  { title: "Build", body: "We design and build your site from your answers. No blank page, no website builder to learn." },
  { title: "Get found", body: "Search setup comes with every plan. From Growth up, each service you describe gets its own page." },
  { title: "Convert", body: "Clear buttons, forms and phone links, so it is easy for a visitor to reach you." },
  { title: "Improve", body: "Understand what visitors do, and keep the site fresh with updates, checks and care after launch." },
];

// A link such as /#process from another page: the browser looks for that spot before the page is drawn, so it is found here once it is.
function useSpotFromAddress() {
  useEffect(() => {
    const spot = /^#([a-z-]{2,30})$/.exec(window.location.hash)?.[1];
    if (spot) document.getElementById(spot)?.scrollIntoView();
  }, []);
}

export function PublicHome() {
  useSpotFromAddress();
  usePremiumRoot();
  useScrollReveal();
  useProcessLine();
  useCountUp();
  usePointerSpotlight();
  usePageWipe();

  return (
    <main className="px">
      <header className="px-nav" aria-label="Primary">
        <a className="px-brand" href="/">
          <span className="px-mark" aria-hidden="true"><BrandLogo /></span>
          <span className="px-brandtext">
            <strong>Terium</strong>{" "}
            <span>Web</span>
          </span>
        </a>
        <nav className="px-links" aria-label="Main navigation">
          <a href="#systems">What you get</a>
          <a href="#pricing">Plans</a>
          <a href="#process">How it works</a>
          <a href="/examples">Examples</a>
          <a className="px-cta" data-px-wipe href="/portal">Client portal</a>
        </nav>
      </header>

      <div className="px-hero">
        <div className="px-wrap px-center">
          <span className="px-eyebrow px-rise"><i />One vision. Limitless future.</span>
          <h1 className="px-rise px-d1">
            Your website should work <em>as hard as your business.</em>
          </h1>
          <p className="px-lede px-rise px-d2">
            We build your website, run it and keep improving it, for businesses of every size. You tell us what you do and get one simple place to see it all.
          </p>
          <div className="px-btns px-rise px-d3">
            <a className="px-btn px-gold" data-px-wipe href="/portal/signup?family=business&tier=growth">
              Build my website <ArrowRight size={18} />
            </a>
            <a className="px-btn px-ghost" href="#pricing">See the plans</a>
          </div>
          <div className="px-chips px-rise px-d4" role="group" aria-label="Terium Web service principles">
            <span>Managed after launch</span>
            <span>Built to keep improving</span>
            <span>Owner-reviewed where it matters</span>
          </div>
        </div>
        <a className="px-cue" data-not-words="" href="#systems" aria-label="Scroll down"><span />Scroll</a>
      </div>

      <TrustedBy />

      <section className="px-sec-glass" id="systems">
        <div className="px-wrap">
          <span className="px-kicker" data-px-reveal>What you get</span>
          <h2 data-px-reveal>A premium site is only the beginning.</h2>
          <div className="px-grid4">
            {lifecycle.map((item, index) => (
              <article className="px-card" data-px-reveal data-px-spot key={item.title}>
                <span className="px-num">{index + 1}</span>
                <h3>{item.title}</h3>
                <p>{item.body}</p>
              </article>
            ))}
          </div>
          <p className="px-more" data-px-reveal><a href="/examples">See example websites <ArrowRight aria-hidden size={16} /></a></p>
          <p className="px-more" data-px-reveal><a href="/why">Why Terium, and when we are not the right choice <ArrowRight aria-hidden size={16} /></a></p>
          {websiteCheckOn ? <p className="px-more" data-px-reveal><a href="/website-check">Have a website already? Check it for free <ArrowRight aria-hidden size={16} /></a></p> : null}
          {webLinkOn ? <p className="px-more" data-px-reveal><a href="/web-link">Several companies on one job? See Web Link <ArrowRight aria-hidden size={16} /></a></p> : null}
        </div>
      </section>

      <section id="pricing">
        <div className="px-wrap">
          <span className="px-kicker" data-px-reveal>Pricing</span>
          <h2 data-px-reveal>Pick a plan. You can change it later.</h2>
          <p className="px-sub" data-px-reveal>
            Every plan is a managed website: design, hosting, security and care included.
          </p>
          <div className="px-tiers">
            {productTiers.map((tier) => {
              const featured = tier.key === "growth";
              return (
                <article className={`px-tier ${featured ? "px-featured" : ""}`} data-px-reveal data-px-spot key={tier.key}>
                  <span className="px-badge">{tier.badge}</span>
                  <h3>{tier.name}</h3>
                  <p>{tier.description}</p>
                  <div className="px-price">{tier.priceLabel}</div>
                  <ul>
                    {tier.features.map((feature) => <li key={feature}>{feature}</li>)}
                  </ul>
                  <div className="px-out">{tier.outcome}</div>
                  <a
                    className={`px-btn ${featured ? "px-gold" : "px-ghost"}`}
                    data-px-wipe
                    href={tier.key === "enterprise" ? "/contact" : `/portal/signup?family=business&tier=${encodeURIComponent(tier.key)}`}
                  >
                    {tier.key === "enterprise" ? "Talk to us about" : "Choose"} {tier.name} <ArrowRight size={17} />
                  </a>
                </article>
              );
            })}
          </div>

          <details className="px-card px-cmp" data-px-reveal>
            <summary>Compare the plans side by side</summary>
            <div className="px-cmp-scroll">
            <table aria-label="Terium Web tier comparison">
              <thead>
                <tr><th>Capability</th><th>Starter</th><th>Growth</th><th>Intelligence</th><th>Enterprise</th></tr>
              </thead>
              <tbody>
                {comparisonRows.map((row) => (
                  <tr key={row.label}>
                    <td>{row.label}{row.help ? <HelpTerm term={row.help} /> : null}</td><td>{row.starter}</td><td>{row.growth}</td><td>{row.intelligence}</td><td>{row.enterprise}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </details>
          <p className="px-more" data-px-reveal><a href="/plans">Everything about the plans, and what is coming next <ArrowRight aria-hidden size={16} /></a></p>
          <ReceptionistSoonBar />
        </div>
      </section>

      <section id="workspace">
        <div className="px-wrap">
          <span className="px-kicker" data-px-reveal>Your client portal</span>
          <h2 data-px-reveal>See your website working.</h2>
          <p className="px-sub" data-px-reveal>
            Health, leads and change requests in one calm place. The preview below shows the Growth plan view with example data.
          </p>
          <PortalPreviewDemo />
        </div>
      </section>

      <section id="process">
        <div className="px-wrap">
          <span className="px-kicker" data-px-reveal>How it works</span>
          <h2 data-px-reveal>Four steps, and most of the work is ours.</h2>
          <div className="px-steps" data-px-steps>
            {[
              ["1", "Choose", "Pick a plan and make your account. It takes about a minute."],
              ["2", "Tell us what matters", "Five short steps, about ten minutes, and you watch your site take shape while you answer."],
              ["3", "Review", "A person checks what you sent and asks if something is missing."],
              ["4", "Build + launch", "We build it, put it online and look after it from then on."],
            ].map(([number, title, body]) => (
              <div className="px-step" data-px-reveal data-px-step key={title}>
                <b>{number}</b>
                <h3>{title}</h3>
                <p>{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <FoundingClientProgram />

      <SecurityBand />

      <section className="px-sec-glass" id="faq">
        <div className="px-wrap">
          <span className="px-kicker" data-px-reveal>Questions</span>
          <h2 data-px-reveal>Good to know before you start.</h2>
          <div className="px-faq" data-px-reveal>
            <details><summary>Which plan should I start with?</summary><p>Starter is a polished managed site. Growth adds visibility and lead generation and is the most popular. Intelligence adds deeper insight and an automatic monthly report with suggestions. Enterprise is custom for multi-location and larger teams.</p></details>
            <details><summary>Why not build it myself?</summary><p>You can. Then hosting, fixes, search setup and updates are also yours, every month. With Terium Web that work is ours, and a person checks your details before we build.</p></details>
            <details><summary>Can I ask for changes after launch?</summary><p>Yes. You ask in your client portal and see there what happens with it, so nothing gets lost in email.</p></details>
            <details><summary>Is advanced tracking always on?</summary><p>No. Click and scroll insight only runs on the plans that include it, and only for visitors who say yes.</p></details>
            <details><summary>Is Terium Web only for small businesses?</summary><p>No. Any business can start with a managed website, whether it is one person or an established company. If you have many locations, a large team, or special requirements, talk to us about Enterprise: we go through what you need and tell you plainly what we can do before anything starts.</p></details>
          </div>
        </div>
      </section>

      <div className="px-wrap" id="final">
        <div className="px-cta-band" data-px-reveal>
          <h2>Ready when you are.</h2>
          <p className="px-sub">Making an account costs nothing. You see your site take shape before you pay.</p>
          <div className="px-btns">
            <a className="px-btn px-gold" data-px-wipe href="/portal/signup?family=business&tier=growth">
              Build my website <ArrowRight size={18} />
            </a>
            <a className="px-btn px-ghost" href="/contact">Ask us something</a>
          </div>
        </div>
      </div>

      <footer>
        <div className="px-wrap px-foot">
          <span>Terium · Terium Web</span>
          <span>Premium managed website systems</span>
          <PublicFooterLinks />
        </div>
      </footer>
    </main>
  );
}
