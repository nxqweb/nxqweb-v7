import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, ImagePlus, Trash2 } from "lucide-react";
import { supabase } from "../lib/supabaseClient";
import { shrinkPhoto } from "../lib/photoShrink";
import { checkUpload, MAX_STORE_PHOTO_BYTES, sendStorePhoto, storePhotoWords } from "../lib/storePhotoUpload";
import { StorePhotoChecks } from "./StorePhotoChecks";
import { isMainLogin } from "../lib/staffAccess";
import { whyNot } from "../lib/whyNot";

type ProductImageManagerProps = {
  productId: string;
};

type ProductImageResult = {
  client_id: string;
  product_id: string;
  image_urls: string[];
};

const bucketName = "commerce-product-images";
const maxImages = 8;
const maxPickSize = 40 * 1024 * 1024; // what may be picked; a photo this big is shrunk before upload and must then fit MAX_STORE_PHOTO_BYTES

function getStoragePath(url: string) {
  const marker = `/storage/v1/object/public/${bucketName}/`;
  const markerIndex = url.indexOf(marker);
  return markerIndex >= 0 ? decodeURIComponent(url.slice(markerIndex + marker.length)) : null;
}

export function ProductImageManager({ productId }: ProductImageManagerProps) {
  const [clientId, setClientId] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [verified, setVerified] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [checkRound, setCheckRound] = useState(0); // a new number makes the list of pictures being checked look again

  // A picture that passed its check is added by the server, so the list can grow while this page is open. Everything that saves the list starts from the newest one.
  async function newestImages(): Promise<string[] | null> {
    if (!supabase) return null;
    const result = await supabase.rpc("get_my_commerce_product_images", { product_uuid: productId });
    if (result.error) return null;
    const urls = (result.data as ProductImageResult | null)?.image_urls;
    return Array.isArray(urls) ? urls : [];
  }

  async function refreshImages() {
    const newest = await newestImages();
    if (newest) setImages(newest);
  }

  async function loadImages() {
    if (!supabase) {
      setVerified(false);
      setLoading(false);
      setError("Product photos are temporarily unavailable.");
      return;
    }
    setLoading(true);
    setVerified(false);
    setError("");
    const result = await supabase.rpc("get_my_commerce_product_images", {
      product_uuid: productId,
    });

    if (result.error) {
      setImages([]);
      setClientId("");
      setError("Product photos could not be loaded right now. No image changes were made.");
      setLoading(false);
      return;
    }

    const data = result.data as ProductImageResult;
    setClientId(data.client_id);
    setImages(Array.isArray(data.image_urls) ? data.image_urls : []);
    setVerified(true);
    setLoading(false);
  }

  useEffect(() => {
    void loadImages();
  }, [productId]); // eslint-disable-line react-hooks/exhaustive-deps -- reload only when the selected product changes

  async function persist(nextImages: string[]) {
    if (!supabase) return false;
    const result = await supabase.rpc("save_my_commerce_product_images", {
      product_uuid: productId,
      image_urls_payload: nextImages,
    });

    if (result.error) {
      setError(whyNot(result.error, "Product photo changes could not be saved. The previous image order and list were left unchanged."));
      return false;
    }

    setImages(nextImages);
    return true;
  }

  async function uploadFiles(fileList: FileList | null) {
    if (!supabase || !fileList || !clientId || !verified || busy) return;
    const selectedFiles = Array.from(fileList);

    if (images.length + selectedFiles.length > maxImages) {
      setError(`A product can have up to ${maxImages} images.`);
      return;
    }

    // Big phone photos are welcome: each one is made smaller in this browser first (src/lib/photoShrink.ts), and only the result must fit.
    const invalidFile = selectedFiles.find(
      (file) => !file.type.startsWith("image/") || file.size > maxPickSize
    );
    if (invalidFile) {
      setError("Use JPG, PNG, WEBP, or GIF images up to 8 MB each.");
      return;
    }

    setBusy(true);
    setError("");
    setMessage("");
    const preparedFiles: File[] = [];
    for (const original of selectedFiles) preparedFiles.push(await shrinkPhoto(original));
    if (preparedFiles.some((file) => file.size > MAX_STORE_PHOTO_BYTES)) {
      setError("Use JPG, PNG, WEBP, or GIF images up to 8 MB each. One of these is still too large after it was made smaller.");
      setBusy(false);
      return;
    }
    try {
      // First everything is sent, then checked one by one so the pictures keep the order they were picked in.
      const sent: string[] = [];
      let problem = "";
      for (const [index, file] of preparedFiles.entries()) {
        setMessage(preparedFiles.length > 1 ? `Uploading ${index + 1} of ${preparedFiles.length}...` : "Uploading...");
        const result = await sendStorePhoto(supabase, clientId, file, { purpose: "product", productId });
        if (!result.ok) { problem = result.message; break; }
        sent.push(result.fileId);
      }
      let live = 0, blocked = 0;
      for (const [index, fileId] of sent.entries()) {
        setMessage(sent.length > 1 ? `Checking ${index + 1} of ${sent.length}...` : "Checking your picture...");
        const state = await checkUpload(supabase, fileId);
        if (state === "live") { live += 1; await refreshImages(); }
        if (state === "caught" || state === "unusable") blocked += 1;
      }
      const waiting = sent.length - live - blocked;
      setMessage([
        live ? `${live} picture${live === 1 ? "" : "s"} added.` : "",
        waiting ? `${waiting} still being checked. ${storePhotoWords({ state: "checking", delayed: false }).text}` : "",
      ].filter(Boolean).join(" "));
      if (problem) setError(sent.length ? `${problem} ${preparedFiles.length - sent.length} of ${preparedFiles.length} pictures were not sent.` : problem);
    } catch {
      setMessage("");
      setError("Something went wrong while uploading. Refresh the page to see which pictures arrived.");
    } finally {
      setCheckRound((round) => round + 1);
      setBusy(false);
    }
  }

  async function removeImage(index: number) {
    if (!supabase || !verified || busy) return;
    const imageUrl = images[index];
    const confirmed = window.confirm("Remove this product image? This does not publish or activate the storefront.");
    if (!confirmed) return;

    setBusy(true);
    setError("");
    setMessage("");
    const newest = await newestImages();
    if (!newest) { setError("The newest picture list could not be loaded, so nothing was changed. Please try again."); setBusy(false); return; }
    const saved = await persist(newest.filter((url) => url !== imageUrl));
    if (saved) {
      const storagePath = getStoragePath(imageUrl);
      if (storagePath && isMainLogin()) { // staff can't delete files; the picture is out of the store either way
        const cleanup = await supabase.storage.from(bucketName).remove([storagePath]);
        if (cleanup.error) {
          setError("The image was removed from the product list, but protected storage cleanup still needs attention.");
          setBusy(false);
          return;
        }
      }
      setMessage("Image removed. No storefront publish was triggered.");
    }
    setBusy(false);
  }

  async function moveImage(index: number, direction: -1 | 1) {
    if (!verified || busy) return;
    const destination = index + direction;
    if (destination < 0 || destination >= images.length) return;
    setBusy(true);
    setError("");
    setMessage("");
    const nextImages = await newestImages();
    const from = nextImages?.indexOf(images[index]) ?? -1, to = nextImages?.indexOf(images[destination]) ?? -1;
    if (!nextImages || from < 0 || to < 0) { if (nextImages) setImages(nextImages); setError("The picture list changed or could not be loaded. Please try the move again."); setBusy(false); return; }
    [nextImages[from], nextImages[to]] = [nextImages[to], nextImages[from]];
    if (await persist(nextImages)) setMessage("Image order saved. No storefront publish was triggered.");
    setBusy(false);
  }

  return (
    <section className="settings-card">
      <div className="panel-title panel-title-row">
        <div className="panel-title">
          <ImagePlus size={19} />
          <div>
            <strong>Product photos</strong>
            <p className="subtle">Upload up to 8 images. The first image is the main storefront photo after an approved storefront publish.</p>
          </div>
        </div>
        <label className="icon-btn" data-tour="photos-upload" aria-disabled={busy || loading || !verified || images.length >= maxImages}>
          <ImagePlus size={15} /> {busy ? "Uploading..." : "Upload photos"}
          <input
            hidden
            multiple
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            disabled={busy || loading || !verified || images.length >= maxImages}
            onChange={(event) => {
              void uploadFiles(event.target.files);
              event.currentTarget.value = "";
            }}
          />
        </label>
      </div>

      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      {message ? <div className="auth-success" role="status">{message}</div> : null}
      <StorePhotoChecks purpose="product" productId={productId} refresh={checkRound} onFinished={() => void refreshImages()} />
      {loading ? <div className="empty-state">Loading product photos...</div> : null}

      {!loading && verified && images.length === 0 ? (
        <div className="empty-state">No photos uploaded yet.</div>
      ) : null}

      {!loading && verified && images.length > 0 ? (
        <div className="settings-grid">
          {images.map((imageUrl, index) => (
            <article className="settings-card" key={imageUrl}>
              <img
                src={imageUrl}
                alt={`Product photo ${index + 1}`}
                style={{ width: "100%", aspectRatio: "1 / 1", objectFit: "cover", borderRadius: "18px" }}
              />
              <strong>{index === 0 ? "Main image" : `Image ${index + 1}`}</strong>
              <div className="panel-actions">
                <button className="icon-btn" type="button" disabled={busy || index === 0} onClick={() => void moveImage(index, -1)}><ArrowUp size={14} /> Move up</button>
                <button className="icon-btn" type="button" disabled={busy || index === images.length - 1} onClick={() => void moveImage(index, 1)}><ArrowDown size={14} /> Move down</button>
                <button className="icon-btn" type="button" disabled={busy} onClick={() => void removeImage(index)}><Trash2 size={14} /> Remove</button>
              </div>
            </article>
          ))}
        </div>
      ) : null}
    </section>
  );
}
