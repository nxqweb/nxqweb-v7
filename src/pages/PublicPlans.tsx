import { ArrowLeft, ArrowRight, Clock3 } from "lucide-react";
import { ProductFamilySignupSelector } from "../components/ProductFamilySignupSelector";
import { byRequestTiers, productTiers } from "../lib/productCatalog";
import { usePremiumRoot, usePointerSpotlight, useScrollReveal } from "../lib/premiumMotion";
import { usePageWipe } from "../lib/usePageWipe";
import { appConfig } from "../lib/appConfig";
import { PublicFooterLinks } from "../components/PublicFooterLinks";

export function PublicPlans() {
  usePremiumRoot();
  useScrollReveal();
  usePointerSpotlight();
  usePageWipe();

  return (
    <main className="px">
      <header className="px-nav" aria-label="Primary">
        <a className="px-brand" href="/">
          <span className="px-mark" aria-hidden="true">{appConfig.companyName.slice(0, 1)}</span>
          <span className="px-brandtext">
            <strong>Terium</strong>{" "}
            <span>Web systems</span>
          </span>
        </a>
        <nav className="px-links" aria-label="Main navigation">
          <a href="/"><ArrowLeft size={16} /> Back home</a>
          <a href="/examples">Examples</a>
          <a className="px-cta" data-px-wipe href="/portal">Client portal</a>
        </nav>
      </header>

      <section className="px-sec-glass">
        <div className="px-wrap">
          <ProductFamilySignupSelector />
        </div>
      </section>

      <section id="tiers">
        <div className="px-wrap">
          <h1 className="sr-only">Terium Web service levels and plans</h1>
          <span className="px-kicker" data-px-reveal>Service tiers</span>
          <h2 data-px-reveal>Four clear service levels, from a polished managed site to a custom growth system.</h2>
          <p className="px-sub" data-px-reveal>
            Product families define the kind of website experience your business needs. Tiers define the level of ongoing service, growth, measurement, and optimization.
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
                    href={tier.key === "enterprise" ? "/contact" : `/portal/signup?family=business&tier=${tier.key}`}
                  >
                    {tier.key === "enterprise" ? "Talk to us about" : "Choose"} {tier.name} <ArrowRight size={16} />
                  </a>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      <section id="by-request" aria-labelledby="by-request-title">
        <div className="px-wrap">
          <span className="px-kicker" data-px-reveal>By request</span>
          <h2 id="by-request-title" data-px-reveal>A done-with-you package, arranged by hand.</h2>
          <div className="px-tiers px-tiers-soon">
            {byRequestTiers.map((tier) => (
              <article className="px-tier" data-px-reveal data-px-spot data-testid="by-request-tier" key={tier.key}>
                <span className="px-badge">{tier.badge}</span>
                <h3>{tier.name}</h3>
                <p>{tier.description}</p>
                <div className="px-price">{tier.priceLabel}</div>
                <p className="px-out">{tier.priceNote}</p>
                <h4>Available now in version 1</h4>
                <ul data-testid="by-request-now">
                  {tier.availableNow.map((feature) => <li key={feature}>{feature}</li>)}
                </ul>
                <h4>Coming later (planned, not available yet)</h4>
                <ul data-testid="by-request-later">
                  {tier.comingLater.map((feature) => <li key={feature}>{feature}</li>)}
                </ul>
                <p className="px-out">{tier.laterPriceNote}</p>
                <div className="px-out">{tier.honestNote}</div>
                <a className="px-btn px-ghost" data-px-wipe href="/contact">{tier.ctaLabel} {tier.name} <ArrowRight size={16} /></a>
              </article>
            ))}
          </div>
        </div>
      </section>

      <div className="px-wrap">
        <div className="px-cta-band" data-px-reveal>
          <Clock3 size={26} />
          <h2>More Terium Web systems are on the way.</h2>
          <p className="px-sub">Planned families stay visible so you can see what is coming, but signup stays closed until each experience is ready for clients.</p>
          <p className="px-sub">
            Coming next: Terium-Booking, Terium-Commerce, Terium-Menu, Terium-Property, Terium-Multi-Location, Terium-Membership, and Terium-Enterprise.
          </p>
          <div className="px-btns">
            <a className="px-btn px-gold" data-px-wipe href="/portal/signup?family=business&tier=growth">
              Start Terium-Business <ArrowRight size={16} />
            </a>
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
