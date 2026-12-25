import { ArrowRight, Check, CircleAlert, ExternalLink } from "lucide-react";
import type { HomeNextStep } from "../lib/homeNextStep";

// The one card on top of the portal home: what happens now, at most one main button, and four stages from "Tell us" to "Live".
export function ClientJourneySummaryCard({ step }: { step: HomeNextStep }) {
  return (
    <section aria-labelledby="home-next-title" className="panel panel-wide home-next" data-testid="home-next-step" data-your-turn={step.yourTurn}>
      <p className="eyebrow">{step.yourTurn ? <CircleAlert aria-hidden size={16} /> : null} {step.kicker}</p>
      <h2 id="home-next-title">{step.title}</h2>
      <p className="home-next-detail">{step.detail}</p>
      <ol aria-label="Your website, step by step" className="home-stages">
        {step.stages.map((stage) => (
          <li aria-current={stage.state === "now" ? "step" : undefined} data-state={stage.state} key={stage.label}>
            <span aria-hidden className="home-stage-dot">{stage.state === "done" ? <Check size={14} /> : null}</span>
            <span>{stage.label}{stage.state === "done" ? <span className="sr-only"> (done)</span> : null}</span>
          </li>
        ))}
      </ol>
      <div className="home-next-actions">
        {step.button ? <a className="wide-btn" href={step.button.href} {...(step.button.outside ? { target: "_blank", rel: "noopener noreferrer" } : {})}>{step.button.label} {step.button.outside ? <ExternalLink aria-hidden size={16} /> : <ArrowRight aria-hidden size={16} />}</a> : null}
        <a className="home-quiet-link" href="/client/journey">See every step</a>
      </div>
    </section>
  );
}
