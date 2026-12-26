import { useEffect, useMemo, useRef, useState } from "react";
import { PREVIEW_PAGE_LABELS, previewConfig, previewNotes, previewPages, type PreviewAnswers, type PreviewBrand, type PreviewPageId } from "../lib/sitePreview";
import { SiteFrame, type Device } from "./SiteFrame";

// The live preview beside the setup wizard: the client's own answers in the real website template, drawn again a moment after they stop typing.
export default function SitePreview({ answers, colourNotes, brand }: { answers: PreviewAnswers; colourNotes: string; brand: PreviewBrand }) {
  const [device, setDevice] = useState<Device>(() => (window.innerWidth < 900 ? "phone" : "desktop"));
  const [page, setPage] = useState<PreviewPageId>("home");
  const [mode, setMode] = useState<"light" | "dark">("dark");
  const [settled, setSettled] = useState({ answers, brand });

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
      <SiteFrame brand={settled.brand} config={config} device={device} mode={mode} page={current} pages={pages} title="Live preview of your website" />
      <p className="subtle site-preview-note">A first look built from your answers, in the real website template. Your team polishes the words before anything goes live, so the finished site will read a little differently.</p>
      {notes.map((note) => <p className="subtle site-preview-note" key={note}>{note}</p>)}
    </section>
  );
}
