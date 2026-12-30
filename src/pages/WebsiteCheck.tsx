import { useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, Check, CircleHelp, Wrench } from "lucide-react";
import { BrandLogo } from "../components/BrandLogo";
import { PublicFooterLinks } from "../components/PublicFooterLinks";
import { askForCheck, wordsFor, type CheckAnswer, type Finding } from "../lib/websiteCheck";
import { usePremiumRoot, usePointerSpotlight, useScrollReveal } from "../lib/premiumMotion";
import { usePageWipe } from "../lib/usePageWipe";
import "../styles/website-check.css";

const TOP = 3;

function ToFix({ item }: { item: Finding }) {
  const text = wordsFor(item);
  if (!text) return null;
  return (
    <li className="wc-item" data-testid="wc-fix">
      <Wrench aria-hidden size={18} />
      <div><h3>{text.fix}</h3><p>{text.why}</p><p className="wc-how"><strong>What to do:</strong> {text.how}</p></div>
    </li>
  );
}

function Report({ report }: { report: NonNullable<CheckAnswer["report"]> }) {
  const toFix = report.findings.filter((item) => item.state === "fix");
  const fine = report.findings.filter((item) => item.state === "fine");
  const unsure = report.findings.filter((item) => item.state === "unsure");
  const summary = toFix.length ? `${toFix.length} ${toFix.length === 1 ? "thing" : "things"} to fix, ${fine.length} already fine.` : unsure.length ? "Nothing to fix in what we could see." : "Everything we looked at is fine. Nice work.";
  return (
    <>
      <p className="wc-sum">{summary}</p>
      <div className="wc-search">
        <span className="wc-label">How it can look in search results</span>
        <span className="wc-from">{report.address}</span>
        <strong>{report.title || "No title yet"}</strong>
        <p>{report.description || "No description yet, so a search engine picks some text itself."}</p>
      </div>
      {toFix.length ? <><h3 className="wc-group">{toFix.length > TOP ? "Start with these" : "To fix"}</h3><ul className="wc-list">{toFix.slice(0, TOP).map((item) => <ToFix item={item} key={item.key} />)}</ul></> : null}
      {toFix.length > TOP ? <><h3 className="wc-group">After that</h3><ul className="wc-list">{toFix.slice(TOP).map((item) => <ToFix item={item} key={item.key} />)}</ul></> : null}
      {unsure.length ? (
        <div className="wc-item wc-unsure">
          <CircleHelp aria-hidden size={18} />
          <div><h3>Some things we couldn&apos;t see</h3><p>This page is drawn by a script after it opens, and our checker reads it without scripts. So we can&apos;t tell about its headline, pictures or contact links.</p></div>
        </div>
      ) : null}
      {fine.length ? <><h3 className="wc-group">Already fine</h3><ul className="wc-fine">{fine.map((item) => <li key={item.key}><Check aria-hidden size={16} />{wordsFor(item)?.fine}</li>)}</ul></> : null}
      <p className="px-note">We read the front page once, just now. This says nothing about your place in search results, and it isn&apos;t a security check.</p>
    </>
  );
}

// The free website check. Off until lib/websiteCheckConfig.ts says otherwise.
export function WebsiteCheck() {
  usePremiumRoot();
  useScrollReveal();
  usePointerSpotlight();
  usePageWipe();
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<CheckAnswer | null>(null);
  const result = useRef<HTMLHeadingElement>(null);

  async function check(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setAnswer(null);
    const got = await askForCheck(address);
    setAnswer(got);
    setBusy(false);
    if (got.report) window.requestAnimationFrame(() => { result.current?.focus({ preventScroll: true }); result.current?.scrollIntoView({ block: "start" }); });
  }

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
          <a className="px-cta" data-px-wipe href="/portal">Client portal</a>
        </nav>
      </header>

      <section>
        <div className="px-wrap wc">
          <span className="px-kicker">Free, no account needed</span>
          <h1>Check your website</h1>
          <p className="px-sub">Type your web address and get a short list in plain words: what is fine, what to fix, and how.</p>
          <form className="wc-form" onSubmit={check} data-not-words="">
            <label htmlFor="wc-address">Web address</label>
            <div>
              <input id="wc-address" name="address" type="text" inputMode="url" autoComplete="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} required maxLength={300} placeholder="example.com"
                value={address} onChange={(event) => setAddress(event.target.value)} aria-describedby="wc-note" />
              <button className="px-btn px-gold" type="submit" aria-disabled={busy}>{busy ? "Checking…" : "Check it"}</button>
            </div>
          </form>
          <p className="px-note" id="wc-note">We don&apos;t keep the address or the report. To stop misuse we count checks with a scrambled code that is deleted after a few days.</p>
          <div role="status" className="wc-status">
            {busy ? <p>Opening the website and reading its front page. This takes a few seconds.</p> : null}
            {answer?.problem ? <p className="wc-problem" data-testid="wc-problem">{answer.problem}</p> : null}
          </div>
          {answer?.report ? (
            <section className="wc-report" aria-labelledby="wc-title" data-testid="wc-report">
              <h2 id="wc-title" ref={result} tabIndex={-1}>{answer.report.address}</h2>
              <Report report={answer.report} />
            </section>
          ) : null}
        </div>
      </section>

      <div className="px-wrap">
        <div className="px-cta-band" data-px-reveal>
          <h2>Rather not do it yourself?</h2>
          <p className="px-sub">We build websites and look after them every month. You can see what one looks like before you decide.</p>
          <div className="px-btns">
            <a className="px-btn px-gold" data-px-wipe href="/plans">See plans <ArrowRight size={16} /></a>
            <a className="px-btn px-ghost" data-px-wipe href="/examples">See example websites</a>
          </div>
        </div>
      </div>

      <footer>
        <div className="px-wrap px-foot">
          <span>Terium · Terium Web</span>
          <PublicFooterLinks />
        </div>
      </footer>
    </main>
  );
}
