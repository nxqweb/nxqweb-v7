import { publicError } from "../lib/plainError";
import { useEffect, useMemo, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { cleanPhoto } from "../lib/photoPrivacy";
import { ArrowLeft, CheckCircle2, ImagePlus, MessageSquareText, Send } from "lucide-react";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";
import { shownPath, sitePlace } from "../lib/sitePlace";
import { checkPublicForm, withFormPass } from "../lib/formGuard";
import { descriptionWithLink, normalizeInspirationLink } from "../lib/commerceRequestExtras";

type PublicRequestSettings = {
  allow_guest_requests: boolean;
  allow_image_uploads: boolean;
  require_budget: boolean;
  require_needed_by_date: boolean;
  max_images_per_request: number;
  max_image_size_mb: number;
  response_time_text: string;
  custom_instructions: string;
  confirmation_message: string;
  allowed_request_types: string[];
};

type FormDataResult = {
  storefront: { store_name: string; store_slug: string };
  settings: PublicRequestSettings;
};

const requestTypeOptions = [
  ["custom_product", "Custom product"],
  ["new_option", "New scent, color, size, or style"],
  ["restock", "Restock request"],
  ["bulk_order", "Bulk or wholesale order"],
  ["personalized", "Personalized product"],
  ["general_suggestion", "General product suggestion"],
] as const;

export function PublicCommerceRequest() {
  const storeSlug = useMemo(() => new URLSearchParams(window.location.search).get("store")?.trim().toLowerCase() || sitePlace()?.shop || "", []);
  const [formData, setFormData] = useState<FormDataResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [requestType, setRequestType] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [preferredContact, setPreferredContact] = useState("email");
  const [productName, setProductName] = useState("");
  const [description, setDescription] = useState("");
  const [inspirationLink, setInspirationLink] = useState("");
  const [quantity, setQuantity] = useState("");
  const [budget, setBudget] = useState("");
  const [neededBy, setNeededBy] = useState("");
  const [referenceFiles, setReferenceFiles] = useState<File[]>([]);
  const [companyWebsite, setCompanyWebsite] = useState("");

  useEffect(() => {
    void loadForm();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- initial request-form bootstrap only

  async function loadForm() {
    setLoading(true);
    setError("");
    if (!storeSlug) {
      setError("This customer request link is missing its storefront name.");
      setLoading(false);
      return;
    }
    if (!isSupabaseConfigured || !supabase) {
      setError("Customer requests are unavailable right now.");
      setLoading(false);
      return;
    }

    const result = await supabase.rpc("get_public_commerce_request_form", { store_slug_input: storeSlug });
    if (result.error) {
      setError(publicError(result.error, "The request form could not be loaded right now. Please try again in a moment."));
      setLoading(false);
      return;
    }

    const loaded = result.data as FormDataResult;
    setFormData(loaded);
    setRequestType(loaded.settings.allowed_request_types[0] || "");
    setLoading(false);
  }

  async function submitRequest(event: FormEvent) {
    event.preventDefault();
    if (!supabase || !formData) return;
    setSubmitting(true);
    setError("");
    setSuccess("");

    const maxBytes = formData.settings.max_image_size_mb * 1024 * 1024;
    const invalidFile = referenceFiles.find((file) => !["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size < 1 || file.size > maxBytes);
    if (referenceFiles.length > formData.settings.max_images_per_request || invalidFile) {
      setSubmitting(false);
      setError(invalidFile
        ? `Each reference must be a JPEG, PNG, or WebP image no larger than ${formData.settings.max_image_size_mb} MB.`
        : `Select no more than ${formData.settings.max_images_per_request} reference images.`);
      return;
    }

    // Optional inspiration link: kept as the last line of the details (no database change). A bad link is explained before anything is sent.
    const link = normalizeInspirationLink(inspirationLink);
    if (!link.ok) { setSubmitting(false); setError(link.error); return; }
    const details = descriptionWithLink(description, link.url);
    if (!details.ok) { setSubmitting(false); setError(details.error); return; }

    const guard = await checkPublicForm("request", storeSlug, companyWebsite);
    if (!guard.allowed) { setSubmitting(false); setError(guard.message); return; }
    const result = await withFormPass(supabase.rpc("submit_public_commerce_customer_request", {
      store_slug_input: storeSlug,
      request_payload: {
        request_type: requestType,
        customer_name: customerName,
        customer_email: customerEmail,
        preferred_contact_method: preferredContact,
        product_name: productName,
        description: details.text,
        desired_quantity: quantity,
        budget_range: budget,
        needed_by_date: neededBy,
        reference_upload_count: referenceFiles.length,
        company_website: companyWebsite,
      },
    }), guard.pass);

    if (result.error) {
      setSubmitting(false);
      setError(publicError(result.error, "Your request could not be sent right now. What you typed is still here, please try again in a moment."));
      return;
    }

    const response = result.data as {
      request_id?: string;
      upload_ticket?: string;
      confirmation_message?: string;
      response_time_text?: string;
    };
    let uploadedCount = 0;
    if (referenceFiles.length > 0) {
      if (!response.request_id || !response.upload_ticket) {
        setError("Your request was received, but secure reference-image upload authorization was unavailable.");
      } else {
        for (const file of referenceFiles) {
          const uploadBody = new FormData();
          uploadBody.append("request_id", response.request_id);
          uploadBody.append("upload_ticket", response.upload_ticket);
          uploadBody.append("file", await cleanPhoto(file), file.name); // without the hidden place, phone and date
          const upload = await supabase.functions.invoke("upload-commerce-request-reference", { body: uploadBody });
          if (upload.error || upload.data?.ok !== true) {
            setError(`Your request was received, but only ${uploadedCount} of ${referenceFiles.length} reference images uploaded. Please contact the store before resubmitting the request.`);
            break;
          }
          uploadedCount += 1;
        }
      }
    }

    setSubmitting(false);
    const uploadNotice = uploadedCount > 0
      ? ` ${uploadedCount} private reference image${uploadedCount === 1 ? " was" : "s were"} received and will remain restricted until security scanning passes.`
      : "";
    setSuccess(`${response.confirmation_message || "Your request was sent successfully."} ${response.response_time_text || ""}${uploadNotice}`.trim());
    setProductName("");
    setDescription("");
    setInspirationLink("");
    setQuantity("");
    setBudget("");
    setNeededBy("");
    setReferenceFiles([]);
  }

  function selectReferenceFiles(event: ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(event.target.files || []);
    const settings = formData?.settings;
    if (!settings) return;
    const maxBytes = settings.max_image_size_mb * 1024 * 1024;
    if (selected.length > settings.max_images_per_request) {
      setError(`Select no more than ${settings.max_images_per_request} reference images.`);
      event.target.value = "";
      setReferenceFiles([]);
      return;
    }
    if (selected.some((file) => !["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size < 1 || file.size > maxBytes)) {
      setError(`Each reference must be a JPEG, PNG, or WebP image no larger than ${settings.max_image_size_mb} MB.`);
      event.target.value = "";
      setReferenceFiles([]);
      return;
    }
    setError("");
    setReferenceFiles(selected);
  }

  const availableTypes = requestTypeOptions.filter(([value]) => formData?.settings.allowed_request_types.includes(value));

  return (
    <main className={sitePlace() ? "nxq-page store-theme" : "nxq-page"}>
      <section className="portal-shell">
        <a className="icon-btn" href={storeSlug ? shownPath(`/store/${encodeURIComponent(storeSlug)}`) : "/"} style={{ width: "fit-content" }}><ArrowLeft size={16} /> Back to store</a>
        <div className="panel-title">
          <MessageSquareText size={24} />
          <div>
            <h1>{formData?.storefront.store_name || "Customer request"}</h1>
            <p className="subtle">Request a custom product, restock, bulk order, or new option from this store.</p>
          </div>
        </div>

        {loading ? <div className="empty-state">Loading request form...</div> : null}
        {error ? <div className="auth-error" role="alert">{error}</div> : null}
        {success ? <div className="auth-success"><CheckCircle2 size={18} /> {success}</div> : null}

        {!loading && formData ? (
          <form className="panel" onSubmit={(event) => void submitRequest(event)}>
            {formData.settings.custom_instructions ? <div className="empty-state">{formData.settings.custom_instructions}</div> : null}

            <div className="setup-form-grid">
              <label><span>Request type</span><select className="auth-input" value={requestType} onChange={(event) => setRequestType(event.target.value)} required>{availableTypes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
              <label><span>Your name</span><input className="auth-input" value={customerName} onChange={(event) => setCustomerName(event.target.value)} maxLength={120} required /></label>
              <label><span>Email</span><input className="auth-input" type="email" value={customerEmail} onChange={(event) => setCustomerEmail(event.target.value)} maxLength={200} required /></label>
              <label><span>Preferred contact</span><select className="auth-input" value={preferredContact} onChange={(event) => setPreferredContact(event.target.value)}><option value="email">Email</option><option value="phone">Phone</option><option value="text">Text message</option></select></label>
              <label><span>Request title</span><input className="auth-input" value={productName} onChange={(event) => setProductName(event.target.value)} placeholder="Example: Custom cedarwood candle" maxLength={160} required /></label>
              <label><span>Quantity</span><input className="auth-input" type="number" min={1} max={100000} value={quantity} onChange={(event) => setQuantity(event.target.value)} /></label>
              <label><span>Budget {formData.settings.require_budget ? "(required)" : "(optional)"}</span><input className="auth-input" value={budget} onChange={(event) => setBudget(event.target.value)} placeholder="Example: $50-$100" required={formData.settings.require_budget} /></label>
              <label><span>Needed by {formData.settings.require_needed_by_date ? "(required)" : "(optional)"}</span><input className="auth-input" type="date" value={neededBy} onChange={(event) => setNeededBy(event.target.value)} required={formData.settings.require_needed_by_date} /></label>
            </div>

            <label className="auth-label"><span>Request details</span><textarea className="auth-input" rows={7} value={description} onChange={(event) => setDescription(event.target.value)} minLength={10} maxLength={5000} placeholder="Describe the product, size, color, style, customization, or restock you need." required /></label>
            <label className="auth-label"><span>Link to a photo of what you want (optional)</span><input className="auth-input" type="text" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="off" maxLength={300} value={inspirationLink} onChange={(event) => setInspirationLink(event.target.value)} placeholder="Paste an Instagram, Pinterest or Google Photos link" aria-describedby="inspiration-hint" /><small id="inspiration-hint" className="subtle">You can also upload pictures below. A link works right away.</small></label>

            {formData.settings.allow_image_uploads && formData.settings.max_images_per_request > 0 ? (
              <label className="auth-label">
                <span><ImagePlus size={16} /> Reference images (optional)</span>
                <input className="auth-input" type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={selectReferenceFiles} />
                <small className="subtle">
                  Select up to {formData.settings.max_images_per_request} JPEG, PNG, or WebP image{formData.settings.max_images_per_request === 1 ? "" : "s"}, {formData.settings.max_image_size_mb} MB each. Files are stored privately in this store's tenant namespace and remain unavailable until security scanning passes.
                </small>
                {referenceFiles.length > 0 ? <small className="subtle">Selected: {referenceFiles.map((file) => file.name).join(", ")}</small> : null}
              </label>
            ) : null}

            <input aria-hidden="true" autoComplete="off" tabIndex={-1} value={companyWebsite} onChange={(event) => setCompanyWebsite(event.target.value)} style={{ position: "absolute", left: "-10000px" }} />
            <button className="wide-btn" type="submit" disabled={submitting || !requestType}><Send size={17} /> {submitting ? "Sending..." : "Send request"}</button>
            <p className="subtle" style={{ textAlign: "center" }}>{formData.settings.response_time_text}</p>
          </form>
        ) : null}
      </section>
    </main>
  );
}
