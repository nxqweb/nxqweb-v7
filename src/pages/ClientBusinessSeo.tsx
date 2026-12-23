import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, CheckCircle2, ExternalLink, Search, ShieldAlert } from "lucide-react";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";
import { HelpTerm } from "../components/HelpTerm";

type SeoIssue={id:string;category:string;severity:string;status:string;title:string;summary:string|null;auto_fixable:boolean;last_seen_at:string};
type SeoArtifact={id:string;artifact_type:string;status:string;git_path:string|null;canonical_base_url:string|null;last_generated_at:string|null;last_verified_at:string|null;last_error:string|null};
type SeoRun={id:string;status:string;source_branch:string;preview_url:string|null;production_url:string|null;production_commit_sha:string|null;last_error:string|null;preview_verified_at:string|null;published_at:string|null;created_at:string};

function runLabel(status:string){return ({generated:"Generating artifacts",preview_building:"Building preview",preview_ready:"Preview verified",promoting:"Promoting safely",production_building:"Publishing",published:"Published",blocked:"Waiting for safe regeneration",failed:"Needs attention",cancelled:"Cancelled"} as Record<string,string>)[status]||status.replaceAll("_"," ");}

export function ClientBusinessSeo(){
  const [issues,setIssues]=useState<SeoIssue[]>([]);
  const [artifacts,setArtifacts]=useState<SeoArtifact[]>([]);
  const [latestRun,setLatestRun]=useState<SeoRun|null>(null);
  const [error,setError]=useState("");
  const [loading,setLoading]=useState(true);
  const [verified,setVerified]=useState(false);

  useEffect(()=>{let active=true;async function load(){
    if(!isSupabaseConfigured||!supabase){if(active){setError("SEO status is temporarily unavailable.");setLoading(false);}return;}
    const session=await supabase.auth.getSession();const user=session.data.session?.user;if(!user){window.location.replace("/portal/login");return;}
    const client=await supabase.from("clients").select("id").eq("auth_user_id",user.id).maybeSingle();
    if(client.error||!client.data){if(active){setError("SEO status could not be loaded right now. No website changes were made.");setLoading(false);}return;}
    const project=await supabase.from("projects").select("id").eq("client_id",client.data.id).order("created_at",{ascending:false}).limit(1).maybeSingle();
    if(project.error||!project.data){if(active){setError("SEO status is not ready for this website yet.");setLoading(false);}return;}
    const [issueRes,artifactRes,runRes]=await Promise.all([
      supabase.from("business_seo_issues").select("id,category,severity,status,title,summary,auto_fixable,last_seen_at").eq("project_id",project.data.id).order("last_seen_at",{ascending:false}),
      supabase.from("project_seo_artifacts").select("id,artifact_type,status,git_path,canonical_base_url,last_generated_at,last_verified_at,last_error").eq("project_id",project.data.id).order("artifact_type"),
      supabase.from("project_seo_refresh_runs").select("id,status,source_branch,preview_url,production_url,production_commit_sha,last_error,preview_verified_at,published_at,created_at").eq("project_id",project.data.id).order("created_at",{ascending:false}).limit(1).maybeSingle(),
    ]);
    if(!active)return;if(issueRes.error||artifactRes.error||runRes.error){setError("SEO data could not be verified right now. Unverified issues and publish states are not shown.");setLoading(false);return;}
    setIssues((issueRes.data||[]) as SeoIssue[]);setArtifacts((artifactRes.data||[]) as SeoArtifact[]);setLatestRun((runRes.data||null) as SeoRun|null);setVerified(true);setLoading(false);
  }void load();return()=>{active=false;};},[]);

  const open=useMemo(()=>issues.filter((issue)=>issue.status==="open"||issue.status==="blocked"||issue.status==="auto_fixing"),[issues]);
  const high=useMemo(()=>open.filter((issue)=>issue.severity==="high"||issue.severity==="critical").length,[open]);
  const readyArtifacts=useMemo(()=>artifacts.filter((artifact)=>artifact.status==="ready"||artifact.status==="published").length,[artifacts]);

  return <main className="nxq-page"><section className="portal-shell">
    <div className="panel-title panel-title-row"><div className="panel-title"><Search size={22}/><div><h1>SEO center<HelpTerm term="seo"/></h1><p className="subtle">Evidence-based SEO status for your Terium-managed website.</p></div></div><a className="icon-btn" href="/client/business"><ArrowLeft size={16}/>Business</a></div>
    {error?<div className="auth-error" role="alert">{error}</div>:null}
    {loading?<div className="empty-state">Loading SEO status...</div>:null}
    {!loading&&verified?<><div className="portal-grid"><section className="panel"><h2>Open issues</h2><div className="status-summary">{open.length}</div></section><section className="panel"><h2>High priority</h2><div className="status-summary">{high}</div></section><section className="panel"><h2>SEO artifacts ready</h2><div className="status-summary">{readyArtifacts}/{artifacts.length}</div></section></div>
    <section className="panel panel-wide"><h2>SEO maintenance publishing</h2><p className="subtle">SEO maintenance remains behind preview, verification, approval, and production safety gates.</p>{!latestRun?<div className="empty-state">No verified SEO maintenance publish run is recorded yet.</div>:<article className="owner-message-card"><div className="panel-title panel-title-row"><div><strong>{runLabel(latestRun.status)}</strong><p className="subtle">Started {new Date(latestRun.created_at).toLocaleString()} · protected maintenance path</p></div><span className="status-summary">{latestRun.status.replaceAll("_"," ")}</span></div>{latestRun.last_error?<div className="auth-error">This SEO maintenance run needs attention. Internal failure details are hidden from the client portal.</div>:null}{latestRun.preview_verified_at?<p className="subtle">Preview verified {new Date(latestRun.preview_verified_at).toLocaleString()}.</p>:null}{latestRun.published_at?<p className="subtle">Production verification recorded {new Date(latestRun.published_at).toLocaleString()}.</p>:null}{latestRun.production_url?<a className="icon-btn" href={latestRun.production_url} target="_blank" rel="noopener noreferrer"><ExternalLink size={16}/>View live website</a>:null}</article>}</section>
    <section className="panel panel-wide"><h2>SEO issues</h2>{open.length===0?<div className="empty-state"><CheckCircle2 size={18}/> No unresolved SEO issues are recorded.</div>:open.map((issue)=><article className="owner-message-card" key={issue.id}><div className="panel-title panel-title-row"><div><strong>{issue.title}</strong><p className="subtle">{issue.category} · {issue.severity} · {issue.status.replaceAll("_"," ")}</p></div>{issue.severity==="high"||issue.severity==="critical"?<ShieldAlert size={18}/>:null}</div>{issue.summary?<p>{issue.summary}</p>:null}<small>{issue.auto_fixable?"This issue may qualify for the guarded safe-fix path after required checks.":"This issue may require review or external evidence before changes are made."}</small></article>)}</section>
    <section className="panel panel-wide"><h2>Sitemap & schema artifacts</h2>{artifacts.length===0?<div className="empty-state">No verified SEO artifacts are recorded yet.</div>:artifacts.map((artifact)=><article className="owner-message-card" key={artifact.id}><strong>{artifact.artifact_type.replaceAll("_"," ")}</strong><p className="subtle">{artifact.status}</p>{artifact.last_error?<div className="auth-error">This artifact needs attention. Internal failure details are hidden from the client portal.</div>:null}</article>)}</section></>:null}
  </section></main>;
}
