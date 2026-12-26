import { useEffect, useRef } from "react";
import { FIRST_STEP, LAST_STEP, MAX_SITE_SERVICES, minutesLeft, servicesRead, SETUP_STEPS, type MissingAnswer, type SetupStep } from "../lib/setupWizard";

// The wizard's frame: the step bar on top and Back / Next at the bottom. Nobody is ever stuck on a step: every step can be opened at any time, and what is missing is listed on the last one.
export function SetupWizardProgress({ step, visited, missing, onStep }: { step: SetupStep; visited: SetupStep; missing: MissingAnswer[]; onStep: (next: SetupStep) => void }) {
  const current = SETUP_STEPS[step - 1];
  const heading = useRef<HTMLHeadingElement>(null);
  const lastStep = useRef(step);
  // After a step change the reader starts at the top of the new step, not wherever the last button was.
  useEffect(() => {
    if (lastStep.current === step) return;
    lastStep.current = step;
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: "start" });
  }, [step]);
  const left = minutesLeft(step);
  return (
    <div className="setup-wizard-top">
      <ol className="setup-wizard-steps" aria-label="Setup steps">
        {SETUP_STEPS.map((item) => {
          const open = missing.some((answer) => answer.step === item.step);
          const state = item.step === step ? "current" : item.step < visited ? (open ? "open" : "done") : "ahead";
          return (
            <li key={item.step}>
              <button aria-current={item.step === step ? "step" : undefined} className={`setup-wizard-step ${state}`} data-testid={`setup-step-${item.step}`} onClick={() => onStep(item.step)} type="button">
                <b aria-hidden="true">{state === "done" ? "✓" : item.step}</b><span>{item.title}</span>
                {state === "done" ? <em className="sr-only">done</em> : state === "open" ? <em className="sr-only">has answers missing</em> : null}
              </button>
            </li>
          );
        })}
      </ol>
      <h3 className="setup-wizard-heading" ref={heading} tabIndex={-1}>Step {step} of {LAST_STEP}: {current.title}</h3>
      <p className="subtle">{current.hint} <span data-testid="setup-minutes-left">{left === 1 ? "About 1 minute left." : `About ${left} minutes left.`}</span></p>
    </div>
  );
}

export function SetupWizardNav({ step, onStep }: { step: SetupStep; onStep: (next: SetupStep) => void }) {
  const next = SETUP_STEPS[step];
  return (
    <div className="setup-wizard-nav">
      {step > FIRST_STEP ? <button className="icon-btn" data-testid="setup-back" onClick={() => onStep((step - 1) as SetupStep)} type="button">Back</button> : <span />}
      {next ? <button className="wide-btn" data-testid="setup-next" onClick={() => onStep(next.step)} type="button">Next: {next.title}</button> : null}
    </div>
  );
}

export function SetupMissingList({ missing, onOpen }: { missing: MissingAnswer[]; onOpen: (answer: MissingAnswer) => void }) {
  if (missing.length === 0) return <div className="notice-card success" data-testid="setup-all-answered"><strong>Everything we need is filled in.</strong><p>Look your preview over, then sign below and send it.</p></div>;
  return (
    <div className="notice-card warning" data-testid="setup-missing">
      <strong>{missing.length === 1 ? "One answer is still missing." : `${missing.length} answers are still missing.`}</strong>
      <ul className="setup-missing-list">{missing.map((answer) => <li key={answer.fieldId}><button className="icon-btn" onClick={() => onOpen(answer)} type="button">{answer.label}</button></li>)}</ul>
    </div>
  );
}

// Reads the typed services back the way the website will split them, and says so when there are more than fit.
export function ServicesRead({ value }: { value: string }) {
  const { shown, left } = servicesRead(value);
  if (shown.length === 0) return null;
  return (
    <div className="setup-services-read" data-testid="services-read" role="status">
      <p className="subtle">Your website will show {shown.length === 1 ? "1 service" : `${shown.length} services`}: {shown.join(" · ")}. A comma or a new line starts a new one.</p>
      {left.length ? <p className="notice-card warning" data-testid="services-too-many"><strong>The website has room for {MAX_SITE_SERVICES} services.</strong> These do not fit yet: {left.join(" · ")}. Put your best {MAX_SITE_SERVICES} first, or join some together.</p> : null}
    </div>
  );
}
