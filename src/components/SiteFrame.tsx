import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { renderPreviewPage, type PreviewBrand, type PreviewConfig, type PreviewPageId } from "../lib/sitePreview";
import { createPreviewScene, type PreviewScene } from "../lib/previewScene";
import { previewTemplate } from "../lib/sitePreviewTemplates";

// One page of a client's website, drawn in a frame with the real website template. Used by the setup wizard's live preview and by the design picker.
// The frame can never run a script (sandbox without allow-scripts, on top of the portal's own security policy) and the page inside has no links, so nothing in it can act or leave.
// "allow-same-origin" is only there so this page can fill the frame in without a flash and show a logo the client just picked.
const WIDTHS = { desktop: 1280, phone: 390 } as const;
export type Device = keyof typeof WIDTHS;
const EMPTY_PAGE = "<!doctype html><html lang=\"en\"><head><title>Website preview</title></head><body></body></html>";
type Props = { config: PreviewConfig; page: PreviewPageId; pages: PreviewPageId[]; device: Device; mode?: "light" | "dark"; brand: PreviewBrand; title: string; tall?: boolean };

export function SiteFrame({ config, page, pages, device, mode = "dark", brand, title, tall = false }: Props) {
  const [width, setWidth] = useState(0);
  const [ready, setReady] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const shown = useRef("");
  const moving = useRef<PreviewScene | null>(null);
  useEffect(() => () => moving.current?.stop(), []);
  const html = useMemo(() => renderPreviewPage(previewTemplate, config, page, pages, { mode, brand }).html, [config, page, pages, mode, brand]);

  // The new page is swapped into the frame in one go, and the reader keeps their place while they type (a different page starts at its top).
  const draw = useCallback(() => {
    const target = frame.current?.contentDocument;
    const view = frame.current?.contentWindow;
    if (!target?.documentElement || !view) return;
    const top = shown.current === page ? view.scrollY : 0;
    const next = new DOMParser().parseFromString(html, "text/html");
    target.replaceChild(target.adoptNode(next.documentElement), target.documentElement);
    view.scrollTo({ top, behavior: "instant" });
    shown.current = page;
    const { scene, recipe, brand_color: tint, fonts } = config.design.mix;
    if (scene || moving.current) {
      moving.current ??= createPreviewScene(() => frame.current);
      moving.current.show(scene ? { scene, recipe, tint, fonts, name: config.business.name, logoUrl: brand.logoUrl } : null, device === "phone" ? 1 : 0.75);
    }
  }, [html, page, config, brand, device]);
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
  const height = (device === "phone" ? 620 : 520) + (tall ? 120 : 0);
  return (
    <div className="site-preview-stage" ref={stage} style={{ height }}>
      <iframe
        onLoad={() => setReady(true)}
        ref={frame}
        sandbox="allow-same-origin"
        srcDoc={EMPTY_PAGE}
        style={{ width: WIDTHS[device], height: scale ? height / scale : height, transform: `translateX(-50%) scale(${scale || 1})` }}
        title={title}
      />
    </div>
  );
}
