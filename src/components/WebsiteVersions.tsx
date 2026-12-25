import { useEffect, useState } from "react";
import { History } from "lucide-react";
import { formatDateTimeShort } from "../lib/format";
import { supabase } from "../lib/supabaseClient";

type Site = { project_id: string; production_url: string | null; clients: { business_name: string } | null };
type Version = { id: string; made_at: string | null; look: string | null; live: boolean };
type Answer = { versions?: Version[]; version?: Version; sure?: boolean; noted?: boolean; error?: string };

async function call(body: Record<string, string>): Promise<Answer> {
  const result = await supabase?.functions.invoke("website-versions", { body });
  if (!result) return { error: "This is not available right now." };
  if (!result.error) return result.data as Answer;
  // The function says in plain words what went wrong; the library hides that inside the response.
  const said = await (result.error.context as Response | undefined)?.json?.().catch(() => null) as Answer | null;
  return { error: said?.error || "This did not work right now. Nothing was changed as far as we know. Reload the list to see what is live." };
}

// The last good version of a website, back online in seconds. No build, no credits.
export function WebsiteVersions() {
  const [sites, setSites] = useState<Site[]>([]);
  const [picked, setPicked] = useState("");
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [asking, setAsking] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    void supabase?.from("project_deployment_configs").select("project_id,production_url,clients(business_name)").not("netlify_site_id", "is", null).order("created_at", { ascending: false }).limit(500)
      .then((found) => setSites((found.data ?? []) as unknown as Site[]));
  }, []);

  async function load(projectId: string) {
    setPicked(projectId); setVersions(null); setAsking(""); setProblem("");
    if (!projectId) return;
    setBusy(true);
    const found = await call({ project_id: projectId });
    setBusy(false);
    if (found.versions) setVersions(found.versions); else setProblem(found.error ?? "The versions could not be read.");
  }
  async function goBack(version: Version) {
    setBusy(true); setProblem(""); setNote("");
    const done = await call({ project_id: picked, deploy_id: version.id, confirmation: "GO_BACK" });
    setBusy(false); setAsking("");
    if (!done.version) { setProblem(done.error ?? "That did not work."); return; }
    await load(picked);
    setNote(`${done.sure ? "Done. That version is live again." : "Netlify took it, but has not confirmed it yet. Reload the list in a minute."} The next update of this website starts from the newest version again, so have the problem fixed first.${done.noted === false ? " Our own record could not be saved, so you may get a warning about a changed page." : ""}`);
  }

  return (
    <section className="panel" data-testid="website-versions">
      <div className="panel-title"><History size={20} /><div><h2>Go back to an older version</h2><p className="subtle">Something broke or a website was changed by someone else? Put a version from before that back online. It takes seconds and costs nothing.</p></div></div>
      <label className="auth-label" htmlFor="versions-site">Website</label>
      <select className="auth-input" disabled={busy} id="versions-site" onChange={(event) => { setNote(""); void load(event.target.value); }} value={picked}>
        <option value="">{sites.length ? "Pick a website" : "No website is connected yet"}</option>
        {sites.map((site) => <option key={site.project_id} value={site.project_id}>{site.clients?.business_name || site.production_url || "Website"}</option>)}
      </select>
      {problem ? <div className="auth-error" role="alert">{problem}</div> : null}
      {note ? <div className="auth-success" role="status">{note}</div> : null}
      {busy && !versions ? <div className="empty-state">Asking Netlify...</div> : null}
      {versions?.length === 0 ? <div className="empty-state">Netlify has no older version of this website anymore.</div> : null}
      {versions?.map((version) => (
        <div className="owner-message-card" key={version.id} style={{ marginTop: ".75rem" }}>
          <strong>{version.made_at ? formatDateTimeShort(version.made_at) : "Date unknown"}</strong>
          <div className="client-control-row">
            {version.look ? <a className="icon-btn" href={version.look} rel="noreferrer" target="_blank">Look at it</a> : null}
            {version.live ? <span>Live now</span> : asking === version.id
              ? <><span>Visitors see this version right away.</span><button className="icon-btn" disabled={busy} onClick={() => void goBack(version)} type="button">{busy ? "Putting it back..." : "Yes, make it live"}</button><button className="icon-btn" disabled={busy} onClick={() => setAsking("")} type="button">Cancel</button></>
              : <button className="icon-btn" disabled={busy} onClick={() => setAsking(version.id)} type="button">Go back to this version</button>}
          </div>
        </div>
      ))}
    </section>
  );
}
