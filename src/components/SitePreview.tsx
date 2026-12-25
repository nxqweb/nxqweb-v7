import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PREVIEW_PAGE_LABELS, previewConfig, previewNotes, previewPages, renderPreviewPage, type PreviewAnswers, type PreviewBrand, type PreviewPageId } from "../lib/sitePreview";
import { createPreviewScene, type PreviewScene } from "../lib/previewScene";
import { previewTemplate } from "../lib/sitePreviewTemplates";

// The live preview beside the setup wizard: the client's own answers in the real website template, drawn again a moment after they stop typing.
// The frame can never run a script (sandbox without allow-scripts, on top of the portal's own security policy) and the page inside has no links, so nothing in it can act or leave.
// "allow-same-origin" is only there so this page can fill the frame in without a flash and show a logo the client just picked.
const WIDTHS = { desktop: 1280, phone: 390 } as const;
type Device = keyof typeof WIDTHS;
const EMPTY_PAGE = "<!doctype html><html lang=\"en\"><head><title>Website preview</title></head><body></body></html>";

export default function SitePreview({ answers, colourNotes, brand }: { answers: PreviewAnswers; colourNotes: string; brand: PreviewBrand }) {
  const [device, setDevice] = useState<Device>(() => (window.innerWidth < 900 ? "phone" : "desktop"));
  const [page, setPage] = useState<PreviewPageId>("home");
  const [mode, setMode] = useState<"light" | "dark">("dark");
  const [settled, setSettled] = useState({ answers, brand });
  const [width, setWidth] = useState(0);
  const [ready, setReady] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const shown = useRef("");
  const moving = useRef<PreviewScene | null>(null);
  useEffect(() => () => moving.current?.stop(), []);

  // `answers` is a new object on every keystroke; its content decides whether anything is drawn again.
  const key = JSON.stringify([answers, brand]);
  const latest = useRef({ answers, brand });
  useEffect(() => { latest.current = { answers, brand }; });
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(latest.current), 250);
    return () => window.clearTimeout(timer);
  }, [key]);

  const config = useMemo(() => previewConfig(settled.answers), [settled]);
  const pages = useMemo(() => previewPages(settled.answers), [settled]);
  const current = pages.includes(page) ? page : "home";
  const html = useMemo(() => renderPreviewPage(previewTemplate, config, current, pages, { mode, brand: settled.brand }).html, [config, current, pages, mode, settled]);

  // The new page is swapped into the frame in one go, and the reader keeps their place while they type (a different page starts at its top).
  const draw = useCallback(() => {
    const target = frame.current?.contentDocument;
    const view = frame.current?.contentWindow;
    if (!target?.documentElement || !view) return;
    const top = shown.current === current ? view.scrollY : 0;
    const next = new DOMParser().parseFromString(html, "text/html");
    target.replaceChild(target.adoptNode(next.documentElement), target.documentElement);
    view.scrollTo({ top, behavior: "instant" });
    shown.current = current;
    const { scene, recipe, brand_color: tint, fonts } = config.design.mix;
    if (scene || moving.current) {
      moving.current ??= createPreviewScene(() => frame.current);
      moving.current.show(scene ? { scene, recipe, tint, fonts, name: config.business.name, logoUrl: settled.brand.logoUrl } : null, device === "phone" ? 1 : 0.75);
    }
  }, [html, current, config, settled, device]);
  useEffect(() => { if (ready) draw(); }, [ready, draw]);

  useEffect(() => {
    const node = stage.current;
    if (!node) return;
    const measure = () => setWidth(node.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const scale = width ? Math.min(1, width / WIDTHS[device]) : 0;
  const height = device === "phone" ? 620 : 520;
  const notes = previewNotes(settled.answers, colourNotes);
  return (
    <section aria-label="Live preview of your website" className="site-preview" data-testid="site-preview">
      <div className="site-preview-bar">
        <strong>Your site so far</strong>
        <div className="site-preview-switch" role="group" aria-label="Preview size">
          {(["desktop", "phone"] as const).map((item) => <button aria-pressed={device === item} className={device === item ? "answer-chip active" : "answer-chip"} key={item} onClick={() => setDevice(item)} type="button">{item === "desktop" ? "Computer" : "Phone"}</button>)}
          {config.design.colorMode === "both" ? <button className="answer-chip" data-testid="preview-mode" onClick={() => setMode(mode === "dark" ? "light" : "dark")} type="button">{mode === "dark" ? "Show light" : "Show dark"}</button> : null}
        </div>
      </div>
      <div className="site-preview-switch" role="group" aria-label="Preview page">
        {pages.map((item) => <button aria-pressed={current === item} className={current === item ? "answer-chip active" : "answer-chip"} data-testid={`preview-page-${item}`} key={item} onClick={() => setPage(item)} type="button">{PREVIEW_PAGE_LABELS[item]}</button>)}
      </div>
      <div className="site-preview-stage" ref={stage} style={{ height }}>
        <iframe
          onLoad={() => setReady(true)}
          ref={frame}
          sandbox="allow-same-origin"
          srcDoc={EMPTY_PAGE}
          style={{ width: WIDTHS[device], height: scale ? height / scale : height, transform: `translateX(-50%) scale(${scale || 1})` }}
          title="Live preview of your website"
        />
      </div>
      <p className="subtle site-preview-note">A first look built from your answers, in the real website template. Your team polishes the words before anything goes live, so the finished site will read a little differently.</p>
      {notes.map((note) => <p className="subtle site-preview-note" key={note}>{note}</p>)}
    </section>
  );
}
