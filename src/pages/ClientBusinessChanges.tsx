import { useEffect, useState } from "react";
import { ArrowLeft, CheckCircle2, MessageSquarePlus } from "lucide-react";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";
import { ChangeQuestion } from "../components/ChangeQuestion";
import { ClientSitePhotos } from "../components/ClientSitePhotos";
import { ClientSiteBrand } from "../components/ClientSiteBrand";
import { brandPreviewUrl, siteBrandGateway } from "../lib/siteBrandConfig";
import { sitePhotosGateway } from "../lib/sitePhotosConfig";
import { createPhotoUploader } from "../lib/sitePhotoUpload";
import { answersFrom, clientChangeState } from "../lib/changeRequests";
import { colourModeOptions, defaultBriefOptions, redesignDescription, redesignProblem, type ColourMode } from "../lib/websiteBrief";
import { whyNot } from "../lib/whyNot";

type RequestRow = {
  id: string;
  request_code: string;
  request_type: string;
  title: string;
  priority: string;
  automation_plan: Record<string, unknown> | null;
  status: string;
  preview_url: string | null;
  published_url: string | null;
  created_at: string;
};

export function ClientBusinessChanges() {
  const [projectId, setProjectId] = useState("");
  const [clientId, setClientId] = useState("");
  const [rows, setRows] = useState<RequestRow[]>([]);
  const [type, setType] = useState("content");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState("normal");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [service, setService] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [historyVerified, setHistoryVerified] = useState(false);
  const [redesignOpen, setRedesignOpen] = useState(() => new URLSearchParams(window.location.search).get("mode") === "redesign");
  const [rdChange, setRdChange] = useState("");
  const [rdStyle, setRdStyle] = useState("");
  const [rdPages, setRdPages] = useState("");
  const [rdColour, setRdColour] = useState<ColourMode>(defaultBriefOptions.colourMode);
  const [rdSeo, setRdSeo] = useState(defaultBriefOptions.seo);
  const [rdSmooth, setRdSmooth] = useState(defaultBriefOptions.smoothScroll);
  const [rdExtra, setRdExtra] = useState("");

  async function load() {
    setLoading(true);
    setHistoryVerified(false);
    setError("");

    if (!isSupabaseConfigured || !supabase) {
      setError("Website changes are temporarily unavailable. No request was changed.");
      setLoading(false);
      return;
    }

    const session = await supabase.auth.getSession();
    const user = session.data.session?.user;
    if (!user) {
      window.location.replace("/portal/login");
      return;
    }

    const client = await supabase.from("clients").select("id").eq("auth_user_id", user.id).maybeSingle();
    if (client.error || !client.data) {
      setError("Your client workspace could not be verified right now. No request was changed.");
      setLoading(false);
      return;
    }

    const project = await supabase
      .from("projects")
      .select("id")
      .eq("client_id", client.data.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (project.error || !project.data) {
      setError("Your website project is not available yet. No request was changed.");
      setLoading(false);
      return;
    }

    setProjectId(project.data.id);
    setClientId(client.data.id);

    const req = await supabase
      .from("website_change_requests")
      .select("id,request_code,request_type,title,priority,status,automation_plan,preview_url,published_url,created_at")
      .eq("project_id", project.data.id)
      .order("created_at", { ascending: false })
      .limit(100);

    if (req.error) {
      setError("Change-request history could not be verified right now. No request was changed.");
      setLoading(false);
      return;
    }

    setRows((req.data || []) as RequestRow[]);
    setHistoryVerified(true);
    setLoading(false);
  }

  useEffect(() => {
    void load();
  }, []);

  async function submit() {
    if (!supabase || !projectId || sending) return;

    setSending(true);
    setError("");
    setMessage("");

    const patch: Record<string, unknown> = {};
    if (phone.trim()) patch.contact_phone = phone.trim();
    if (email.trim()) patch.contact_email = email.trim();
    if (service.trim()) patch.add_services = service.split(",").map((value) => value.trim()).filter(Boolean);

    const result = await supabase.rpc("submit_current_client_change_request", {
      target_project_id: projectId,
      target_request_type: type,
      target_title: title,
      target_description: description,
      target_priority: priority,
      target_payload: { patch },
    });

    setSending(false);

    if (result.error) {
      setError(whyNot(result.error, "Your change request could not be submitted. Nothing was queued or published; please try again."));
      return;
    }

    setMessage("Change request submitted. Terium will route it through the protected review, build, and preview path before any publish action.");
    setTitle("");
    setDescription("");
    setPhone("");
    setEmail("");
    setService("");
    await load();
  }

  async function answer(row: RequestRow, text: string): Promise<string> {
    if (!supabase) return "Your answer could not be sent. Please try again.";
    let result = await supabase.rpc("answer_current_client_change_request", { target_request_id: row.id, answer_text: text });
    const byMessage = result.error?.code === "PGRST202"; // until migration draft 70 is applied the answer goes to the team as a message
    if (byMessage) result = await supabase.rpc("send_client_portal_message", { message_text: `Answer about my website change ${row.request_code}: ${text}` });
    if (result.error) return "Your answer could not be sent. Please try again.";
    setMessage(byMessage ? "Thank you. Your answer is with our team, in your messages." : "Thank you. We go on with your change.");
    await load();
    return "";
  }

  async function submitRedesign() {
    const input = { whatToChange: rdChange, styleDirection: rdStyle, pagesNeeded: rdPages, options: { colourMode: rdColour, seo: rdSeo, smoothScroll: rdSmooth, colourTheme: defaultBriefOptions.colourTheme, background: defaultBriefOptions.background, colourNotes: defaultBriefOptions.colourNotes }, extra: rdExtra };
    const problem = redesignProblem(input);
    if (problem) { setError(problem); return; }
    if (!supabase || !projectId) { setError("Website changes are temporarily unavailable. No request was changed."); return; }
    setSending(true);
    setError("");
    setMessage("");
    const result = await supabase.rpc("submit_current_client_change_request", {
      target_project_id: projectId,
      target_request_type: "design",
      target_title: "Redesign my website",
      target_description: redesignDescription(input),
      target_priority: "normal",
      target_payload: { patch: {} },
    });
    setSending(false);
    if (result.error) { setError(whyNot(result.error, "Your redesign request could not be submitted. Nothing was queued or published; please try again.")); return; }
    setMessage("Redesign request submitted. Terium will route it through the protected review, build, and preview path before anything is published.");
    setRdChange(""); setRdStyle(""); setRdPages(""); setRdExtra("");
    setRedesignOpen(false);
    await load();
  }

  return (
    <main className="nxq-page">
      <section className="portal-shell">
        <div className="panel-title panel-title-row">
          <div className="panel-title">
            <MessageSquarePlus size={22} />
            <div>
              <h1>Website changes</h1>
              <p className="subtle">Ask for a change here and see how far it is.</p>
            </div>
          </div>
          <a className="icon-btn" href="/client/business"><ArrowLeft size={16} /> Business</a>
        </div>

        {error ? <div className="auth-error" role="alert">{error}</div> : null}
        {message ? <div className="auth-success"><CheckCircle2 size={16} /> {message}</div> : null}

        {rows.filter((row) => row.status === "needs_info").map((row) => (
          <section className="panel panel-wide" key={row.id}>
            <h2>A question about "{row.title}"</h2>
            <ChangeQuestion id={row.id} onAnswer={(text) => answer(row, text)} question={typeof row.automation_plan?.question === "string" ? row.automation_plan.question : ""} />
          </section>
        ))}

        {redesignOpen ? (
          <section className="panel panel-wide" data-testid="redesign-panel">
            <h2>Redesign my website</h2>
            <div className="notice-card">Tell us what you want different. Everything is optional except what to change. This goes through the same protected review and preview as every change; nothing is published directly. A person on our team reads your request and applies the changes, and the look choices below are passed along to them. To add new pictures, upload them on the Files card in your portal once the request is in.</div>
            <label className="auth-label" htmlFor="rd-change">What would you like to change? <em className="required-mark">(required)</em></label>
            <textarea className="auth-input" disabled={sending || loading} id="rd-change" maxLength={1500} rows={4} value={rdChange} onChange={(event) => setRdChange(event.target.value)} placeholder="Example: a fresher look, new colours, a gallery of my work, fewer pages." />
            <label className="auth-label" htmlFor="rd-style">New style direction</label>
            <textarea className="auth-input" disabled={sending || loading} id="rd-style" maxLength={1500} rows={3} value={rdStyle} onChange={(event) => setRdStyle(event.target.value)} placeholder="Describe the look you want now, in your own words." />
            <label className="auth-label" htmlFor="rd-pages">Pages or sections wanted</label>
            <textarea className="auth-input" disabled={sending || loading} id="rd-pages" maxLength={1500} rows={2} value={rdPages} onChange={(event) => setRdPages(event.target.value)} placeholder="Example: Home, Services, My work, Reviews, Contact" />
            <fieldset className="website-look">
              <legend>Your website's look</legend>
              <div className="website-look-modes" role="radiogroup" aria-label="Website colour mode">
                {colourModeOptions.map((option) => (
                  <label className={rdColour === option.value ? "look-mode active" : "look-mode"} key={option.value}>
                    <input checked={rdColour === option.value} disabled={sending || loading} name="rd-colour-mode" onChange={() => setRdColour(option.value)} type="radio" value={option.value} />
                    <span><strong>{option.label}</strong><small>{option.hint}</small></span>
                  </label>
                ))}
              </div>
              <label className="look-check"><input checked={rdSeo} disabled={sending || loading} onChange={(event) => setRdSeo(event.target.checked)} type="checkbox" /><span><strong>Let search engines list my website (SEO)</strong></span></label>
              <label className="look-check"><input checked={rdSmooth} disabled={sending || loading} onChange={(event) => setRdSmooth(event.target.checked)} type="checkbox" /><span><strong>Smooth scrolling</strong></span></label>
            </fieldset>
            {siteBrandGateway && supabase && clientId ? <ClientSiteBrand gateway={siteBrandGateway} previewUrl={brandPreviewUrl} upload={createPhotoUploader(supabase, clientId)} /> : null}
            {sitePhotosGateway && supabase && clientId ? <ClientSitePhotos gateway={sitePhotosGateway} upload={createPhotoUploader(supabase, clientId)} /> : null}
            <label className="auth-label" htmlFor="rd-extra">Anything else?</label>
            <textarea className="auth-input" disabled={sending || loading} id="rd-extra" maxLength={1500} rows={2} value={rdExtra} onChange={(event) => setRdExtra(event.target.value)} />
            <button className="wide-btn" disabled={sending || loading || !projectId || rdChange.trim().length < 5} onClick={() => void submitRedesign()} type="button">{sending ? "Submitting…" : "Send redesign request"}</button>
            {!sending && !loading && projectId && rdChange.trim().length < 5 ? <p className="subtle" data-testid="redesign-send-hint">Fill in "What would you like to change?" above (at least 5 characters) to turn on this button.</p> : null}
          </section>
        ) : (
          <section className="panel panel-wide"><button className="wide-btn" data-testid="open-redesign" onClick={() => setRedesignOpen(true)} type="button">Redesign my website</button></section>
        )}

        <section className="panel panel-wide">
          <h2>New request</h2>
          <div className="notice-card">Tell us what should be different. Nothing on your website changes right away: we check it first, and you see here how far it is.</div>
          <div className="setup-form-grid">
            <label><span>Type</span><select className="auth-input" disabled={sending || loading} value={type} onChange={(event) => setType(event.target.value)}>{["content", "image", "service", "pricing", "new_page", "domain", "seo", "design", "location", "other"].map((value) => <option key={value} value={value}>{value.replaceAll("_", " ")}</option>)}</select></label>
            <label><span>Priority</span><select className="auth-input" disabled={sending || loading} value={priority} onChange={(event) => setPriority(event.target.value)}>{["low", "normal", "high", "urgent"].map((value) => <option key={value}>{value}</option>)}</select></label>
            <label><span>Title</span><input className="auth-input" disabled={sending || loading} value={title} maxLength={160} onChange={(event) => setTitle(event.target.value)} /></label>
            <label><span>Description</span><textarea className="auth-input" disabled={sending || loading} value={description} maxLength={6000} rows={5} onChange={(event) => setDescription(event.target.value)} /></label>
            <label><span>New phone number (optional)</span><input className="auth-input" disabled={sending || loading} value={phone} onChange={(event) => setPhone(event.target.value)} /></label>
            <label><span>New email address (optional)</span><input className="auth-input" disabled={sending || loading} type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
            <label><span>Services to add, with commas between (optional)</span><input className="auth-input" disabled={sending || loading} value={service} onChange={(event) => setService(event.target.value)} /></label>
          </div>
          <button className="wide-btn" disabled={sending || loading || !projectId || title.trim().length < 3 || description.trim().length < 5} onClick={() => void submit()} type="button">{sending ? "Submitting…" : "Submit change request"}</button>
        </section>

        <section className="panel panel-wide">
          <h2>Request history</h2>
          {loading ? <div className="empty-state">Loading change requests...</div> : null}
          {!loading && historyVerified && rows.length === 0 ? <div className="empty-state">No change requests yet.</div> : null}
          {!loading && historyVerified && rows.length > 0 ? <div style={{ display: "grid", gap: ".8rem" }}>{rows.map((row) => {
            const state = clientChangeState(row.status, row.automation_plan);
            const answered = answersFrom(row.automation_plan?.client_answers);
            return (
              <article className="owner-message-card" key={row.id}>
                <div className="panel-title panel-title-row"><div><strong>{row.title}</strong><p className="subtle">{row.request_code} · {row.request_type.replaceAll("_", " ")} · {new Date(row.created_at).toLocaleDateString("en-US", { dateStyle: "long" })}</p></div><span className="status-summary">{state.label}</span></div>
                {state.detail ? <p>{state.detail}</p> : null}
                {answered.map((entry, index) => <p className="subtle" key={index}>{entry.question ? `${entry.question} ` : ""}You answered: {entry.answer}</p>)}
                {row.preview_url ? <a className="icon-btn" href={row.preview_url} target="_blank" rel="noreferrer">Preview</a> : null}
                {row.published_url ? <a className="icon-btn" href={row.published_url} target="_blank" rel="noreferrer">Published site</a> : null}
              </article>
            );
          })}</div> : null}
        </section>
      </section>
    </main>
  );
}
