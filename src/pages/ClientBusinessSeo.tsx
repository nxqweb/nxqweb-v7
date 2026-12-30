import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, CheckCircle2, CircleDashed, ExternalLink, Search, ShieldAlert } from "lucide-react";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";
import { HelpTerm } from "../components/HelpTerm";
import { PageWords } from "../components/PageWords";
import { savedAdvice } from "../../supabase/functions/_shared/seo-advice.mjs";

type SeoIssue={id:string;severity:string;status:string;title:string;summary:string|null;auto_fixable:boolean;evidence:{pages?:string[]}|null};
type SeoArtifact={artifact_type:string;status:string;last_verified_at:string|null;metadata:{checked_by?:string;listed?:boolean;pages_checked?:string[];advice?:unknown}|null};
type SeoRun={id:string;status:string;source_branch:string;preview_url:string|null;production_url:string|null;production_commit_sha:string|null;last_error:string|null;preview_verified_at:string|null;published_at:string|null;created_at:string};

function runLabel(status:string){return ({generated:"Preparing files",preview_building:"Building preview",preview_ready:"Preview checked",promoting:"Promoting safely",production_building:"Publishing",published:"Published",blocked:"Starting again with the newest version",failed:"Needs attention",cancelled:"Cancelled"} as Record<string,string>)[status]||status.replaceAll("_"," ");}

const PARTS:[string,string,string][]=[
  ["sitemap","Site map","A list of your pages that helps search engines find all of them."],
  ["robots","Open to search engines and AI assistants","A small file that invites them in, ChatGPT, Gemini and Claude included."],
  ["local_business_schema","Business details for machines","Your name, area and contact details in a form search engines understand."],
];
function pageName(path:string){return path==="/"?"Home":path.replace(/^\/|\.html$|\/$/g,"").replaceAll("-"," ").replaceAll("/",", ").replace(/^./,(letter)=>letter.toUpperCase());}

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
      supabase.from("business_seo_issues").select("id,severity,status,title,summary,auto_fixable,evidence").eq("project_id",project.data.id).order("last_seen_at",{ascending:false}),
      supabase.from("project_seo_artifacts").select("artifact_type,status,last_verified_at,metadata").eq("project_id",project.data.id).order("artifact_type"),
      supabase.from("project_seo_refresh_runs").select("id,status,source_branch,preview_url,production_url,production_commit_sha,last_error,preview_verified_at,published_at,created_at").eq("project_id",project.data.id).order("created_at",{ascending:false}).limit(1).maybeSingle(),
    ]);
    if(!active)return;if(issueRes.error||artifactRes.error||runRes.error){setError("SEO data could not be verified right now. Unverified issues and publish states are not shown.");setLoading(false);return;}
    setIssues((issueRes.data||[]) as SeoIssue[]);setArtifacts((artifactRes.data||[]) as SeoArtifact[]);setLatestRun((runRes.data||null) as SeoRun|null);setVerified(true);setLoading(false);
  }void load();return()=>{active=false;};},[]);

  const open=useMemo(()=>issues.filter((issue)=>issue.status==="open"||issue.status==="blocked"||issue.status==="auto_fixing"),[issues]);
  const check=useMemo(()=>artifacts.find((artifact)=>artifact.metadata?.checked_by==="run-website-maintenance"&&artifact.last_verified_at),[artifacts]);
  const checkedOn=check?.last_verified_at?new Date(check.last_verified_at).toLocaleDateString(undefined,{year:"numeric",month:"long",day:"numeric"}):"";
  const pages=check?.metadata?.pages_checked??[];
  const advice=savedAdvice(check?.metadata);

  return <main className="nxq-page"><section className="portal-shell">
    <div className="panel-title panel-title-row"><div className="panel-title"><Search size={22}/><div><h1>SEO center<HelpTerm term="seo"/></h1><p className="subtle">How easy your website is to read for Google and AI assistants.</p></div></div><a className="icon-btn" href="/client/business"><ArrowLeft size={16}/>Business</a></div>
    {error?<div className="auth-error" role="alert">{error}</div>:null}
    {loading?<div className="empty-state">Loading SEO status...</div>:null}
    {!loading&&verified?<>
    {check?.metadata?.listed===false?<section className="panel panel-wide"><h2>Your website is set to stay out of search</h2><p>Search engines are asked not to list it. If you did not ask for that, <a href="/client/business/changes">ask for a change</a> and it gets switched on.</p></section>:null}
    <div className="portal-grid"><section className="panel"><h2>Last check</h2><div className="status-summary">{checkedOn||"Not checked yet"}</div></section><section className="panel"><h2>Pages read</h2><div className="status-summary">{check?pages.length:"None yet"}</div></section><section className="panel"><h2>Things to fix</h2><div className="status-summary">{check?open.length:"Not known yet"}</div></section></div>
    <section className="panel panel-wide"><h2>Things to fix</h2>{!check?<div className="empty-state"><CircleDashed size={18}/> The first check has not run yet. It runs by itself once your website is live.</div>:open.length===0?<div className="empty-state"><CheckCircle2 size={18}/> The check on {checkedOn} found nothing to fix.</div>:open.map((issue)=><article className="owner-message-card" key={issue.id}><div className="panel-title panel-title-row"><strong>{issue.title}</strong>{issue.severity==="high"||issue.severity==="critical"?<ShieldAlert size={18} aria-label="Important"/>:null}</div>{issue.summary?<p>{issue.summary}</p>:null}{issue.evidence?.pages?.length?<p className="subtle">Where: {issue.evidence.pages.map(pageName).join(", ")}</p>:null}<small>{issue.auto_fixable?"This is written again with your next website update.":"This needs a person to look at it."}</small></article>)}</section>
    {advice.length?<section className="panel panel-wide" data-testid="seo-advice"><h2>What to do next</h2><p className="subtle">From the check on {checkedOn}, the most useful first. A line goes away with the next check once it is done.</p>{advice.map((item)=><article className="owner-message-card" key={item.key}><strong>{item.title}</strong><p>{item.text}</p><a className="icon-btn" href={item.href}>{item.action}</a></article>)}</section>:null}
    <PageWords/>
    {check?<section className="panel panel-wide"><h2>What is set up</h2>{PARTS.map(([type,name,text])=>{const on=artifacts.some((artifact)=>artifact.artifact_type===type&&artifact.status==="published");return <article className="owner-message-card" key={type}><strong>{name}: {on?"on your website":"not found"}</strong><p className="subtle">{text}</p></article>;})}<p className="subtle">Pages read: {pages.map(pageName).join(", ")}.</p></section>:null}
    {latestRun?<section className="panel panel-wide"><h2>Latest search update</h2><article className="owner-message-card"><div className="panel-title panel-title-row"><strong>{runLabel(latestRun.status)}</strong><span className="subtle">Started {new Date(latestRun.created_at).toLocaleString()}</span></div>{latestRun.last_error?<div className="auth-error">This update needs attention. We are looking into it.</div>:null}{latestRun.published_at?<p className="subtle">Live since {new Date(latestRun.published_at).toLocaleString()}.</p>:null}{latestRun.production_url?<a className="icon-btn" href={latestRun.production_url} target="_blank" rel="noopener noreferrer"><ExternalLink size={16}/>View live website</a>:null}</article></section>:null}
    <p className="subtle">This page shows how your website is set up. It does not show your place in search results, and nobody can promise one.</p></>:null}
  </section></main>;
}
