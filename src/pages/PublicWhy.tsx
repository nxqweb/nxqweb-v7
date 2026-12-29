import { ArrowLeft, ArrowRight } from "lucide-react";
import { BrandLogo } from "../components/BrandLogo";
import { PublicFooterLinks } from "../components/PublicFooterLinks";
import { usePremiumRoot, usePointerSpotlight, useScrollReveal } from "../lib/premiumMotion";
import { usePageWipe } from "../lib/usePageWipe";
import { notForYou, reasons, shares, straight } from "../lib/whyTerium";

// Why a business would pick Terium, and when it should not. The words are in src/lib/whyTerium.ts, each with its proof in scripts/test-why-page.mjs.
export function PublicWhy() {
  usePremiumRoot();
  useScrollReveal();
  usePointerSpotlight();
  usePageWipe();

  return (
    <main className="px">
      <header className="px-nav" aria-label="Primary">
        <a className="px-brand" href="/">
          <span className="px-mark" aria-hidden="true"><BrandLogo /></span>
          <span className="px-brandtext"><strong>Terium</strong>{" "}<span>Web systems</span></span>
        </a>
        <nav className="px-links" aria-label="Main navigation">
          <a href="/"><ArrowLeft size={16} /> Back home</a>
          <a href="/plans">Plans</a>
          <a href="/examples">Examples</a>
          <a className="px-cta" data-px-wipe href="/portal">Client portal</a>
        </nav>
      </header>

      <section>
        <div className="px-wrap">
          <h1 className="sr-only">Why Terium</h1>
          <span className="px-kicker" data-px-reveal>Why Terium</span>
          <h2 data-px-reveal>A website is never finished. That part is our job.</h2>
          <p className="px-sub" data-px-reveal>Six reasons, in plain words. Under each one is a place where you can check it yourself.</p>
          <div className="px-grid3">
            {reasons.map((reason) => (
              <article className="px-card px-why" data-px-reveal data-px-spot key={reason.key}>
                <h3>{reason.title}</h3>
                <p>{reason.body}</p>
                <a href={reason.href}>{reason.look} <ArrowRight aria-hidden size={16} /></a>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="px-sec-glass" aria-labelledby="why-who">
        <div className="px-wrap">
          <span className="px-kicker" data-px-reveal>Who does what</span>
          <h2 data-px-reveal id="why-who">Most of the work is ours.</h2>
          <div className="px-shares" data-px-reveal>
            {shares.map((share) => (
              <div key={share.key}>
                <h3>{share.task}</h3>
                <p><strong>We:</strong> {share.we}.</p>
                <p><strong>You:</strong> {share.you}.</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section aria-labelledby="why-straight">
        <div className="px-wrap">
          <span className="px-kicker" data-px-reveal>Straight answers</span>
          <h2 data-px-reveal id="why-straight">Ask us the hard questions.</h2>
          <div className="px-faq" data-px-reveal>
            {straight.map((item) => <details key={item.title}><summary>{item.title}</summary><p>{item.body}</p></details>)}
          </div>
        </div>
      </section>

      <section className="px-sec-glass" aria-labelledby="why-not">
        <div className="px-wrap">
          <span className="px-kicker" data-px-reveal>Honest check</span>
          <h2 data-px-reveal id="why-not">When we are not the right choice.</h2>
          <ul className="px-plain" data-px-reveal>{notForYou.map((line) => <li key={line}>{line}</li>)}</ul>
        </div>
      </section>

      <div className="px-wrap">
        <div className="px-cta-band" data-px-reveal>
          <h2>Sounds like a fit?</h2>
          <p className="px-sub">For one person or a big company. See your site take shape first, then decide.</p>
          <div className="px-btns">
            <a className="px-btn px-gold" data-px-wipe href="/portal/signup?family=business&tier=growth">Build my website <ArrowRight size={16} /></a>
            <a className="px-btn px-ghost" data-px-wipe href="/contact">Ask us something</a>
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
