import { useCallback, useEffect, useRef, useState } from "react";
import {
  BACKGROUND_CHOICES, brandErrorMessage, brandProblem, canSave, fitPlan, fitsBuilder, pictureKindOf, pictureStatus, savedMessage, sizeAdvice,
  type BackgroundMode, type BrandKind, type BrandPicture, type Picked, type SiteBrand, type SiteBrandGateway,
} from "../lib/siteBrand";
import type { PhotoUploader } from "../lib/sitePhotos";
import type { PreviewBrand } from "../lib/sitePreview";

// The client's own LOGO and BACKGROUND for their website (plan: docs/BUSINESS_SITE_BRAND_PLAN.md). Pick a picture, see plain advice, tick the rights box, save. Nothing goes on the
// website until the safety check has finished AND the site is next updated; the card says so. The background can also be one of three looks we make for the client.
type PickedFile = { file: File; info: Picked; previewUrl: string };
type Props = { gateway: SiteBrandGateway; upload: PhotoUploader; previewUrl: (storagePath: string) => Promise<string | null>; onLook?: (look: PreviewBrand) => void };
const empty: Record<BrandKind, PickedFile | null> = { logo: null, background: null };
const noTicks = { logo: { rights: false, small: false }, background: { rights: false, small: false } };
const titles: Record<BrandKind, string> = { logo: "Your logo", background: "Your own background picture" };
const helps: Record<BrandKind, string> = {
  logo: "Use your own logo, as big as you have it (2000 pixels wide or more looks best). A PNG with a see-through background is ideal. We put it on a light or dark backing so it is always easy to read. Please do not use someone else's logo.",
  background: "A calm picture works best. It sits behind your whole website and we soften it automatically so your text stays easy to read. Avoid pictures with words on them.",
};

// Reads the picture's real size in the browser; null when it cannot be read as a picture.
async function readPicture(file: File): Promise<Picked | null> {
  const kind = pictureKindOf(file);
  if (!kind) return null;
  try {
    const bitmap = await createImageBitmap(file);
    const info = { kind, bytes: file.size, width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return info;
  } catch { return null; }
}

// Shrinks to at most 2400 px and, for big pictures, to a size the website builder accepts. A logo keeps its type (a see-through PNG stays see-through); only a big PNG background becomes a JPEG.
// Falls back to the original file when nothing needs doing or when anything about resizing goes wrong (the size check afterwards still protects the builder's limit).
async function fitPicture(file: File, kind: BrandKind, info: Picked): Promise<File> {
  const plan = fitPlan(kind, info);
  if (!plan.needsWork) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    canvas.width = plan.width;
    canvas.height = plan.height;
    const context = canvas.getContext("2d");
    if (!context) { bitmap.close(); return file; }
    if (plan.type === "image/jpeg") { context.fillStyle = "#ffffff"; context.fillRect(0, 0, canvas.width, canvas.height); } // a JPEG has no see-through areas
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    for (const quality of plan.qualities) {
      const blob: Blob | null = await new Promise((resolve) => canvas.toBlob(resolve, plan.type, quality));
      if (blob && blob.size > 0 && fitsBuilder(blob.size)) {
        const extension = plan.type === "image/png" ? "png" : plan.type === "image/webp" ? "webp" : "jpg";
        return new File([blob], file.name.replace(/\.[^.]+$/, "") + "." + extension, { type: plan.type });
      }
    }
    return file;
  } catch { return file; }
}

const swatch: Record<BackgroundMode, string> = {
  none: "linear-gradient(135deg, #101827, #070b12)",
  aurora: "radial-gradient(60% 80% at 15% 10%, rgba(143,211,255,.7), transparent 70%), radial-gradient(60% 80% at 90% 40%, rgba(181,156,255,.6), transparent 70%), #0a0f18",
  grid: "linear-gradient(rgba(255,255,255,.18) 1px, transparent 1px) 0 0 / 14px 14px, linear-gradient(90deg, rgba(255,255,255,.18) 1px, transparent 1px) 0 0 / 14px 14px, #0a0f18",
  spotlight: "radial-gradient(70% 90% at 50% -10%, rgba(143,211,255,.8), transparent 70%), #0a0f18",
  image: "repeating-linear-gradient(45deg, #1b2332 0 6px, #232d40 6px 12px)",
};

// Whether a logo needs a light or a dark backing to stay readable: the same rule as the website template's script (chooseTone in templates/business-v2/app.js). "" when it cannot be read.
async function logoTone(url: string): Promise<PreviewBrand["logoTone"]> {
  try {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.src = url;
    await image.decode();
    const size = 24;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return "";
    context.drawImage(image, 0, 0, size, size);
    const { data } = context.getImageData(0, 0, size, size);
    let solid = 0;
    let light = 0;
    for (let index = 0; index < data.length; index += 4) {
      if (data[index + 3] < 128) continue;
      solid += 1;
      light += 0.2126 * data[index] + 0.7152 * data[index + 1] + 0.0722 * data[index + 2];
    }
    if (solid === 0) return "";
    return solid / (size * size) > 0.95 || light / solid / 255 < 0.5 ? "light" : "dark";
  } catch { return ""; }
}

export function ClientSiteBrand({ gateway, upload, previewUrl, onLook }: Props) {
  const [brand, setBrand] = useState<SiteBrand | null>(null);
  const [loadError, setLoadError] = useState("");
  const [picked, setPicked] = useState(empty);
  const [ticks, setTicks] = useState(noTicks);
  const [previews, setPreviews] = useState<Record<BrandKind, string>>({ logo: "", background: "" });
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [problems, setProblems] = useState<Record<BrandKind, string>>({ logo: "", background: "" });
  const [error, setError] = useState("");
  const blobUrls = useRef<string[]>([]);

  const refresh = useCallback(async () => {
    try {
      const next = await gateway.list();
      setBrand(next);
      setLoadError("");
      const entries = await Promise.all((["logo", "background"] as BrandKind[]).map(async (kind) => [kind, next[kind] ? (await previewUrl(next[kind]!.storagePath)) ?? "" : ""] as const));
      setPreviews({ logo: entries[0][1], background: entries[1][1] });
    } catch (caught) {
      setLoadError(brandErrorMessage(caught));
    }
  }, [gateway, previewUrl]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => () => { blobUrls.current.forEach((url) => URL.revokeObjectURL(url)); }, []);

  // The setup wizard's live preview: a logo shows there as soon as it is picked, before it is saved. A picture the team has hidden stays out of it, like on the real site.
  const logoUrl = picked.logo?.previewUrl || (brand?.logo && !brand.logo.ownerHidden ? previews.logo : "");
  const backgroundUrl = brand?.background && !brand.background.ownerHidden ? previews.background : "";
  const logoShowName = brand?.logoShowName ?? true;
  const backgroundMode = brand?.backgroundMode ?? "none";
  useEffect(() => {
    if (!onLook) return;
    let live = true;
    void (async () => {
      const tone = logoUrl ? await logoTone(logoUrl) : "";
      if (live) onLook({ logoUrl, logoTone: tone, logoShowName, background: backgroundMode, backgroundUrl });
    })();
    return () => { live = false; };
  }, [onLook, logoUrl, backgroundUrl, logoShowName, backgroundMode]);

  async function choose(kind: BrandKind, file: File | undefined) {
    setError(""); setMessage("");
    setProblems((current) => ({ ...current, [kind]: "" }));
    const previous = picked[kind];
    if (previous) URL.revokeObjectURL(previous.previewUrl);
    setPicked((current) => ({ ...current, [kind]: null }));
    setTicks((current) => ({ ...current, [kind]: { rights: false, small: false } }));
    if (!file) return;
    const problem = brandProblem(file);
    if (problem) { setProblems((current) => ({ ...current, [kind]: problem })); return; }
    const info = await readPicture(file);
    if (!info) { setProblems((current) => ({ ...current, [kind]: "That picture could not be read. Please try a different file." })); return; }
    const url = URL.createObjectURL(file);
    blobUrls.current.push(url);
    setPicked((current) => ({ ...current, [kind]: { file, info, previewUrl: url } }));
  }

  async function save(kind: BrandKind) {
    const item = picked[kind];
    if (!item || busy) return;
    setBusy(kind); setError(""); setMessage("");
    const ready = await fitPicture(item.file, kind, item.info);
    if (!fitsBuilder(ready.size)) { setBusy(""); setError("That picture is still too large after shrinking. Please choose a smaller one."); return; }
    const sent = await upload(ready);
    if (!sent.ok) { setBusy(""); setError(sent.message); return; }
    try {
      await gateway.save(kind, sent.fileId);
    } catch (caught) {
      setBusy(""); setError(brandErrorMessage(caught)); return;
    }
    setBusy("");
    URL.revokeObjectURL(item.previewUrl);
    setPicked((current) => ({ ...current, [kind]: null }));
    setTicks((current) => ({ ...current, [kind]: { rights: false, small: false } }));
    setMessage(savedMessage(kind));
    await refresh();
  }

  async function remove(kind: BrandKind) {
    if (busy || !window.confirm(kind === "logo" ? "Take your logo off your website? The file itself stays in your Files." : "Take your background picture off your website? The file itself stays in your Files.")) return;
    setBusy(kind); setError(""); setMessage("");
    try { await gateway.remove(kind); setMessage(kind === "logo" ? "Your logo was removed." : "Your background picture was removed."); }
    catch (caught) { setError(brandErrorMessage(caught)); }
    setBusy("");
    await refresh();
  }

  async function chooseMode(mode: BackgroundMode) {
    if (busy || !brand || brand.backgroundMode === mode) return;
    setBusy("mode"); setError(""); setMessage("");
    try { await gateway.saveSettings({ backgroundMode: mode }); setBrand({ ...brand, backgroundMode: mode }); setMessage("Your background choice is saved. It shows the next time your site is updated."); }
    catch (caught) { setError(brandErrorMessage(caught)); }
    setBusy("");
    await refresh();
  }

  async function toggleName(show: boolean) {
    if (busy || !brand) return;
    setBusy("name"); setError(""); setMessage("");
    try { await gateway.saveSettings({ logoShowName: show }); setBrand({ ...brand, logoShowName: show }); }
    catch (caught) { setError(brandErrorMessage(caught)); }
    setBusy("");
    await refresh();
  }

  function pictureBlock(kind: BrandKind, current: BrandPicture | null) {
    const item = picked[kind];
    const check = item ? canSave(kind, item.info, ticks[kind]) : null;
    const advice = item ? sizeAdvice(kind, item.info) : null;
    const state = current ? pictureStatus(current) : null;
    return (
      <div className="site-brand-block" data-testid={`site-brand-${kind}`}>
        <strong>{titles[kind]}</strong>
        <p className="subtle">{helps[kind]}</p>
        {current ? (
          <div className="site-photo-row">
            {previews[kind] ? <img alt="" className="site-photo-thumb" src={previews[kind]} style={{ objectFit: "contain", background: "repeating-conic-gradient(#d9d9d9 0 25%, #fff 0 50%) 0 0 / 14px 14px" }} /> : null}
            <div className="site-photo-fields">
              <strong>{current.fileName}</strong>
              {state ? <span className={`scan-pill ${state.tone}`}>{state.text}</span> : null}
              <div className="site-photo-actions"><button className="icon-btn" disabled={Boolean(busy)} onClick={() => void remove(kind)} type="button">Remove {kind === "logo" ? "logo" : "picture"}</button></div>
            </div>
          </div>
        ) : null}
        <label className="auth-label" htmlFor={`brand-file-${kind}`}>{current ? "Choose a different picture" : "Choose a picture"} <small>(PNG, JPG or WebP)</small></label>
        <input accept="image/png,image/jpeg,image/webp" className="auth-input" disabled={Boolean(busy)} id={`brand-file-${kind}`} onChange={(event) => { void choose(kind, event.target.files?.[0]); event.target.value = ""; }} type="file" />
        {problems[kind] ? <p className="auth-error" role="alert">{problems[kind]}</p> : null}
        {item && advice ? (
          <div className="site-photo-row" data-testid={`site-brand-picked-${kind}`}>
            <img alt="" className="site-photo-thumb" src={item.previewUrl} style={{ objectFit: "contain", background: "repeating-conic-gradient(#d9d9d9 0 25%, #fff 0 50%) 0 0 / 14px 14px" }} />
            <div className="site-photo-fields">
              <strong>{item.file.name}</strong>
              <p className="subtle">{item.info.width} × {item.info.height} pixels. {advice.message}</p>
              {advice.mustAcknowledge ? <label className="look-check"><input checked={ticks[kind].small} onChange={(event) => setTicks((currentTicks) => ({ ...currentTicks, [kind]: { ...currentTicks[kind], small: event.target.checked } }))} type="checkbox" /><span><strong>I understand it may look soft, use it anyway</strong></span></label> : null}
              <label className="look-check"><input checked={ticks[kind].rights} onChange={(event) => setTicks((currentTicks) => ({ ...currentTicks, [kind]: { ...currentTicks[kind], rights: event.target.checked } }))} type="checkbox" /><span><strong>This picture is mine, or I have permission to use it on my website</strong></span></label>
              {check && !check.ok ? <p className="subtle" data-testid={`site-brand-reason-${kind}`}>{check.reason}</p> : null}
              <button className="wide-btn" disabled={Boolean(busy) || !check?.ok} onClick={() => void save(kind)} type="button">{busy === kind ? "Saving..." : kind === "logo" ? "Save my logo" : "Save my background picture"}</button>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <fieldset className="site-photos site-brand" data-testid="site-brand">
      <legend>Your logo and background</legend>
      <p className="subtle">Make your website look like yours. Your logo shows at the top of your website and in the big panel under the headline. Pictures are checked for safety first, and they show on your website the next time it is updated.</p>
      {loadError ? <p className="auth-error" role="alert">{loadError}</p> : null}
      {brand ? (
        <>
          {pictureBlock("logo", brand.logo)}
          <label className="look-check"><input checked={brand.logoShowName} disabled={Boolean(busy)} onChange={(event) => void toggleName(event.target.checked)} type="checkbox" /><span><strong>Show my business name next to my logo</strong><small>Turn this off if your logo already spells out your name.</small></span></label>

          <fieldset className="website-look">
            <legend>Background</legend>
            <div className="website-look-modes" role="radiogroup" aria-label="Website background">
              {BACKGROUND_CHOICES.map((choice) => {
                const unavailable = choice.mode === "image" && !brand.background;
                return (
                  <label className={brand.backgroundMode === choice.mode ? "look-mode active" : "look-mode"} key={choice.mode}>
                    <input checked={brand.backgroundMode === choice.mode} disabled={Boolean(busy) || unavailable} name="site-brand-background" onChange={() => void chooseMode(choice.mode)} type="radio" value={choice.mode} />
                    <span>
                      <span aria-hidden="true" style={{ display: "inline-block", width: "3.2rem", height: "1.6rem", borderRadius: ".4rem", marginRight: ".6rem", verticalAlign: "middle", border: "1px solid rgba(255,255,255,.2)", background: swatch[choice.mode] }} />
                      <strong>{choice.label}</strong>
                      <small>{unavailable ? "Upload a picture below first." : choice.hint}</small>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
          {pictureBlock("background", brand.background)}
          {brand.logo || brand.background ? <button className="icon-btn" disabled={Boolean(busy)} onClick={() => { setMessage(""); void refresh(); }} type="button">Check picture status</button> : null}
        </>
      ) : !loadError ? <p className="subtle" role="status">Loading...</p> : null}
      {message ? <p className="subtle" role="status">{message}</p> : null}
      {error ? <p className="auth-error" role="alert">{error}</p> : null}
    </fieldset>
  );
}
