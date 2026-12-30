import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";

export type BubbleHandle = { pop: () => void };

// One glass bubble with a product photo or the shop's logo inside. The plain <img> under the glass is the real picture: it shows until the live one is ready, and stays when the browser
// cannot draw or read it. Without a photo a small candle flame burns inside. Decorative: whatever sits around it says what it is.
export function StoreBubble({ src, seed, logo = false, dim = false, className = "", ref }: { src: string | null; seed: number; logo?: boolean; dim?: boolean; className?: string; ref?: Ref<BubbleHandle> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const running = useRef<BubbleHandle | null>(null);
  const [state, setState] = useState<"plain" | "glass" | "live">("plain");
  useImperativeHandle(ref, () => ({ pop: () => running.current?.pop() }), []);
  useEffect(() => {
    let gone = false;
    let stop = () => {};
    void import("./engine").then(({ startBubble }) => {
      if (gone || !canvas.current) return;
      const bubble = startBubble(canvas.current, { url: src, logo, seed, dim, onReady: (own) => { if (!gone) setState(own ? "live" : "glass"); } });
      if (!bubble) return;
      setState("glass");
      running.current = bubble;
      stop = bubble.stop;
    }).catch(() => { /* the plain glass stays */ });
    return () => { gone = true; running.current = null; stop(); setState("plain"); };
  }, [src, logo, seed, dim]);
  return (
    <span className={`store-bubble ${className}`} data-state={state} data-logo={logo ? "true" : undefined} aria-hidden="true">
      {src ? <img src={src} alt="" loading={logo ? undefined : "lazy"} /> : null}
      <canvas ref={canvas} />
    </span>
  );
}
