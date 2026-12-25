import { useMemo, useState } from "react";
import { designPreview, type ClientDesign, type DesignerView } from "../lib/siteDesigner";
import { PREVIEW_PAGE_LABELS, type PreviewBrand, type PreviewPageId } from "../lib/sitePreview";
import { SiteFrame, type Device } from "./SiteFrame";

// One design as the finished website, with its moving background and the client's own logo. Loaded on demand, because it brings the whole website template along.
export default function DesignShow({ design, business, brand }: { design: ClientDesign; business: DesignerView["business"]; brand: PreviewBrand }) {
  const [device, setDevice] = useState<Device>(() => (window.innerWidth < 900 ? "phone" : "desktop"));
  const [page, setPage] = useState<PreviewPageId>("home");
  const config = useMemo(() => designPreview(design, business), [design, business]);
  return (
    <div className="site-preview design-show">
      <div className="site-preview-bar">
        <div aria-label="Page" className="site-preview-switch" role="group">
          {business.pages.map((item) => <button aria-pressed={page === item} className={page === item ? "answer-chip active" : "answer-chip"} key={item} onClick={() => setPage(item)} type="button">{PREVIEW_PAGE_LABELS[item]}</button>)}
        </div>
        <div aria-label="Size" className="site-preview-switch" role="group">
          {(["desktop", "phone"] as const).map((item) => <button aria-pressed={device === item} className={device === item ? "answer-chip active" : "answer-chip"} key={item} onClick={() => setDevice(item)} type="button">{item === "desktop" ? "Computer" : "Phone"}</button>)}
        </div>
      </div>
      <SiteFrame brand={brand} config={config} device={device} page={page} pages={business.pages} tall title={`Your website in the design "${design.name}"`} />
    </div>
  );
}
