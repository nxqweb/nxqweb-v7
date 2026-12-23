import { useEffect, useRef } from "react";
import circuit from "../assets/circuit.webp";
import { runCircuitPulse } from "../lib/circuitPulse";
import { BrandLogo } from "./BrandLogo";

// The circuit artwork behind every agency page, with the logo in its middle and light running along the wires into it. It never intercepts clicks (pointer-events: none) and is hidden from assistive tech.
// The logo is a separate layer on top of the picture, so a new logo only has to change in BrandLogo.tsx (and the two icon files). Look: styles/agency/glass.css.
export function PremiumBackdrop() {
  const holder = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const root = document.documentElement;
    const lessMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let stop: (() => void) | null = null;
    let past = false;
    let tooSlow = false;

    // The light runs only while the artwork is really in view: near the top of the page, tab in front, motion welcome.
    const decide = () => {
      const run = !past && !tooSlow && !document.hidden && !lessMotion.matches;
      if (run && !stop && canvas.current && stage.current) stop = runCircuitPulse(canvas.current, stage.current, () => document.body.dataset.nxqTheme === "light", () => { tooSlow = true; decide(); });
      if (!run && stop) { stop(); stop = null; }
    };
    const onScroll = () => {
      const now = window.scrollY > window.innerHeight * 0.3;
      if (now === past) return;
      past = now;
      root.classList.toggle("px-past", past);
      decide();
    };
    const onPointer = (event: PointerEvent) => {
      if (past || !holder.current) return;
      holder.current.style.setProperty("--px-px", ((event.clientX / window.innerWidth - 0.5) * 2).toFixed(3));
      holder.current.style.setProperty("--px-py", ((event.clientY / window.innerHeight - 0.5) * 2).toFixed(3));
    };
    onScroll();
    decide();
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("visibilitychange", decide);
    lessMotion.addEventListener("change", decide);
    const finePointer = !lessMotion.matches && window.matchMedia("(pointer: fine)").matches;
    if (finePointer) window.addEventListener("pointermove", onPointer, { passive: true });
    return () => {
      stop?.();
      root.classList.remove("px-past");
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", decide);
      lessMotion.removeEventListener("change", decide);
      window.removeEventListener("pointermove", onPointer);
    };
  }, []);

  return (
    <div className="px-bg" aria-hidden="true" ref={holder}>
      <div className="px-stage" ref={stage}>
        <img alt="" className="px-circuit" src={circuit} />
        <div className="px-stage-logo"><BrandLogo version="platinum" /></div>
      </div>
      <canvas className="px-pulse" ref={canvas} />
    </div>
  );
}
