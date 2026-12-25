// The moving background inside the setup form's live preview, made by the very same files a client's site gets (templates/business-v2/scenes). Loaded only when someone picks a scene.
// The preview frame can never run a script, and browsers do not show a canvas in such a frame. So the form draws the scene on its own canvas and plays it in the frame as a silent live video.
// It keeps running while they type, so the picture does not start over on every letter.
import type { Scene } from "../../templates/business-v2/scenes/engine.js";

const sceneFiles = import.meta.glob<{ scene?: Scene; sceneFrom?: (recipe: unknown) => Scene }>("../../templates/business-v2/scenes/{pool,coffee,trees,bubbles,silk,blueprint,carpaint,neon,coals,custom}.js");
export type PreviewSceneSpec = { scene: string; logoUrl: string; tint: string; name: string; fonts: string; recipe?: unknown };
export type PreviewScene = { show: (spec: PreviewSceneSpec | null, quality: number) => void; stop: () => void };

function loadImage(url: string): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = "anonymous"; // the logo comes from our own storage; without this the browser would not let us read its shape
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = url;
  });
}

export function createPreviewScene(frame: () => HTMLIFrameElement | null): PreviewScene {
  let key = "";
  let screen: HTMLVideoElement | null = null;
  let running: { refresh: () => void; stop: () => void } | null = null;
  const place = () => {
    const page = frame()?.contentDocument;
    if (!page?.body || !screen) return;
    page.body.prepend(screen);
    page.documentElement.dataset.sceneOn = "yes";
    void screen.play().catch(() => undefined); // moving a video around the page pauses it
    running?.refresh();
  };
  const stop = () => {
    running?.stop();
    if (screen) { (screen.srcObject as MediaStream | null)?.getTracks().forEach((track) => track.stop()); screen.remove(); }
    running = null; screen = null; key = "";
  };
  return {
    stop,
    show(spec, quality) {
      if (!spec) { stop(); return; }
      const wanted = JSON.stringify([spec, quality]);
      if (wanted === key) { place(); return; }
      stop();
      key = wanted;
      const load = sceneFiles[`../../templates/business-v2/scenes/${spec.scene}.js`];
      if (!load) return;
      void Promise.all([import("../../templates/business-v2/scenes/engine.js"), load(), loadImage(spec.logoUrl)]).then(async ([engine, made, image]) => {
        const scene = made.scene ?? made.sceneFrom?.(spec.recipe); // a ready scene, or one put together for this client
        if (!scene) return;
        const page = frame()?.contentDocument;
        const view = frame()?.contentWindow;
        const canvas = document.createElement("canvas");
        if (key !== wanted || !page?.body || !view || !canvas.captureStream) return;
        const style = view.getComputedStyle(page.documentElement);
        const font = style.getPropertyValue("--display").trim() || style.fontFamily;
        // The letter is drawn in the site's own lettering, whose file the frame has loaded.
        await page.fonts.load(`800 100px ${font}`).catch(() => undefined);
        if (key !== wanted) return;
        const logo = (image && engine.logoFromImage(document, image)) || engine.logoFromLetter(page, spec.name, font);
        const video = page.createElement("video");
        video.className = "scene-canvas"; video.muted = true; video.playsInline = true; video.setAttribute("aria-hidden", "true");
        page.body.prepend(video);
        const live = engine.startScene(canvas, { scene, logo, tint: spec.tint, view, quality, size: () => [video.clientWidth, video.clientHeight], stage: () => frame()?.contentDocument?.getElementById("scene-stage") ?? null });
        if (!live) { video.remove(); return; } // no moving pictures on this device: the preview keeps the scene's plain colors
        video.srcObject = canvas.captureStream();
        screen = video; running = live;
        place();
      }).catch(() => undefined); // a file that did not load: the preview keeps the scene's plain colors
    },
  };
}
