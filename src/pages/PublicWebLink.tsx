import { useState } from "react";
import { ArrowLeft, ArrowRight, Check, Lock } from "lucide-react";
import { BrandLogo } from "../components/BrandLogo";
import { PublicFooterLinks } from "../components/PublicFooterLinks";
import { exampleLines, lateChoices, lateExample, lookers, notForYou, parts, steps, straight } from "../lib/aboutWebLink";
import { dayOf } from "../lib/webLink";
import { usePremiumRoot, usePointerSpotlight, useScrollReveal } from "../lib/premiumMotion";
import { usePageWipe } from "../lib/usePageWipe";
import "../styles/web-link-page.css";

// What Web Link is, for a company that never heard of it. Off together with Web Link (lib/webLinkConfig.ts). The words are in src/lib/aboutWebLink.ts, each with its proof in scripts/test-web-link-page.mjs.
export function PublicWebLink() {
  usePremiumRoot();
  useScrollReveal();
  usePointerSpotlight();
  usePageWipe();
  const [late, setLate] = useState<number>(1);
  const [who, setWho] = useState(lookers[0].side);
  const held = lateExample(late, dayOf(new Date())), looker = lookers.find((one) => one.side === who)!, seen = exampleLines.filter((line) => line.sees.includes(who)).length;

  return (
    <main className="px">
      <header className="px-nav" aria-label="Primary">
        <a className="px-brand" href="/">
          <span className="px-mark" aria-hidden="true"><BrandLogo /></span>
          <span className="px-brandtext"><strong>Terium</strong>{" "}<span>Web Link</span></span>
        </a>
        <nav className="px-links" aria-label="Main navigation">
          <a href="/"><ArrowLeft size={16} /> Terium Web</a>
          <a href="/contact">Contact</a>
          <a className="px-cta" data-px-wipe href="/link">Log in</a>
        </nav>
      </header>

      <section>
        <div className="px-wrap">
          <h1 className="sr-only">Terium Web Link</h1>
          <span className="px-kicker" data-px-reveal>Terium Web Link</span>
          <h2 data-px-reveal>Every company on the job, on the same page.</h2>
          <p className="px-sub" data-px-reveal>What has to arrive, who has to show up, what is late and what that holds up. For builders, contractors and everybody who brings them something.</p>
          <div className="px-btns wlp-start" data-px-reveal>
            <a className="px-btn px-gold" data-px-wipe href="/link">Make a login <ArrowRight size={16} /></a>
            <a className="px-btn px-ghost" data-px-wipe href="/contact">Ask us something</a>
          </div>
        </div>
      </section>

      <section className="px-sec-glass" aria-labelledby="wlp-late">
        <div className="px-wrap">
          <span className="px-kicker" data-px-reveal>Try it</span>
          <h2 data-px-reveal id="wlp-late">The concrete is late. Now what?</h2>
          <div className="px-card wlp-try" data-px-reveal data-testid="wlp-late">
            <div aria-label="How late the concrete is" className="wlp-choices" role="group">{lateChoices.map((days) => <button aria-pressed={late === days} key={days} onClick={() => setLate(days)} type="button">{days ? `${days} day${days === 1 ? "" : "s"} late` : "On time"}</button>)}</div>
            <div aria-live="polite">{held.length ? <><p><strong>This holds up:</strong></p><ul>{held.map((line) => <li key={line}>{line}</li>)}</ul></> : <p><strong>Nothing has to wait.</strong> The slab is poured, the columns go up, the inspection stands.</p>}</div>
            <p className="wlp-small">A made-up job. Web Link works this out the same way on yours, from the dates everybody typed.</p>
          </div>
        </div>
      </section>

      <section aria-labelledby="wlp-parts">
        <div className="px-wrap">
          <span className="px-kicker" data-px-reveal>What is in it</span>
          <h2 data-px-reveal id="wlp-parts">Eight things a job needs to know.</h2>
          <div className="px-grid4">
            {parts.map((part) => <article className="px-card" data-px-reveal data-px-spot key={part.key}><h3>{part.title}</h3><p>{part.body}</p></article>)}
          </div>
        </div>
      </section>

      <section className="px-sec-glass" aria-labelledby="wlp-who">
        <div className="px-wrap">
          <span className="px-kicker" data-px-reveal>Who sees what</span>
          <h2 data-px-reveal id="wlp-who">Shared where it helps. Private where it counts.</h2>
          <p className="px-sub" data-px-reveal>These five lines belong to a concrete crew. Look at them through somebody else&apos;s eyes.</p>
          <div className="px-card wlp-try" data-px-reveal data-testid="wlp-who">
            <div aria-label="Who is looking" className="wlp-choices" role="group">{lookers.map((one) => <button aria-pressed={who === one.side} key={one.side} onClick={() => setWho(one.side)} type="button">{one.label}</button>)}</div>
            <p aria-live="polite"><strong>{looker.label} sees {seen} of {exampleLines.length}.</strong></p>
            <ul className="wlp-lines">{exampleLines.map((line) => { const open = line.sees.includes(who); return <li className={open ? undefined : "is-hidden"} key={line.key}>{open ? <Check aria-hidden size={18} /> : <Lock aria-hidden size={18} />}<span>{open ? line.text : "Not for them"}<small>{line.note}</small></span></li>; })}</ul>
            <p className="wlp-small">Every line says who may see it, and only the company it belongs to can change that. For the others a hidden line is not there at all.</p>
          </div>
        </div>
      </section>

      <section aria-labelledby="wlp-steps">
        <div className="px-wrap">
          <span className="px-kicker" data-px-reveal>How it starts</span>
          <h2 data-px-reveal id="wlp-steps">One company starts. The others join for free.</h2>
          <div className="px-grid3">
            {steps.map((step, index) => <article className="px-card" data-px-reveal data-px-spot key={step.key}><span className="px-num">{index + 1}</span><h3>{step.title}</h3><p>{step.body}</p></article>)}
          </div>
        </div>
      </section>

      <section className="px-sec-glass" aria-labelledby="wlp-straight">
        <div className="px-wrap">
          <span className="px-kicker" data-px-reveal>Straight answers</span>
          <h2 data-px-reveal id="wlp-straight">What it does, and what it doesn&apos;t.</h2>
          <div className="px-faq" data-px-reveal>{straight.map((item) => <details key={item.key}><summary>{item.title}</summary><p>{item.body}</p></details>)}</div>
        </div>
      </section>

      <section aria-labelledby="wlp-not">
        <div className="px-wrap">
          <span className="px-kicker" data-px-reveal>Honest check</span>
          <h2 data-px-reveal id="wlp-not">When it is not for you.</h2>
          <ul className="px-plain" data-px-reveal>{notForYou.map((line) => <li key={line}>{line}</li>)}</ul>
        </div>
      </section>

      <div className="px-wrap">
        <div className="px-cta-band" data-px-reveal>
          <h2>Got a job with more than one company on it?</h2>
          <p className="px-sub">Make a login, look around, and tell us how many jobs you run.</p>
          <div className="px-btns">
            <a className="px-btn px-gold" data-px-wipe href="/link">Make a login <ArrowRight size={16} /></a>
            <a className="px-btn px-ghost" data-px-wipe href="/contact">Ask us something</a>
          </div>
        </div>
      </div>

      <footer>
        <div className="px-wrap px-foot">
          <span>Terium · Terium Web Link</span>
          <span>One page for every company on the job</span>
          <PublicFooterLinks />
        </div>
      </footer>
    </main>
  );
}
