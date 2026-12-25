import { useEffect, useRef } from "react";

// The golden-hour sky behind the whole page. The light comes from the big logo bubble. Without it the page keeps the still colors from store-bubbles.css.
export function StoreBubbleSky() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let gone = false;
    let stop: (() => void) | null = null;
    void import("./engine").then(({ startSky }) => { if (!gone && canvas.current) stop = startSky(canvas.current, () => document.querySelector(".store-bubble[data-logo]")); }).catch(() => { /* still colors */ });
    return () => { gone = true; stop?.(); };
  }, []);
  return <div className="store-sky" aria-hidden="true"><canvas ref={canvas} /></div>;
}
