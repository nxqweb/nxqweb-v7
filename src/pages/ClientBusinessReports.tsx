import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, FileClock, Lightbulb, TrendingUp } from "lucide-react";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";
import { buildCycle, statusLabel } from "../lib/reportCycle";
import type { CyclePlan, CycleReport } from "../lib/reportCycle";
import { buildValueView } from "../lib/reportValue";
import "../styles/trend-chart.css";
import "../styles/report-value.css";

type Recommendation={id:string;category:string;priority:string;title:string;summary:string;status:string;auto_safe:boolean;created_at:string};
export function ClientBusinessReports(){
  const [recommendations,setRecommendations]=useState<Recommendation[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [plan,setPlan]=useState<CyclePlan|null>(null);
  const [cycleReports,setCycleReports]=useState<CycleReport[]>([]);
  const [cycleError,setCycleError]=useState(false);
  const [pickedMonth,setPickedMonth]=useState("");
  const [cycleAt,setCycleAt]=useState(()=>Date.now());

  useEffect(()=>{let active=true;async function load(){
    setLoading(true);
    setError("");
    if(!isSupabaseConfigured||!supabase){if(active){setError("Reports are temporarily unavailable. No report or recommendation data was changed.");setLoading(false);}return;}
    const sessionResult=await supabase.auth.getSession();
    if(!sessionResult.data.session){window.location.replace("/portal/login");return;}
    const [i,p,m]=await Promise.all([
      supabase.from("client_improvement_recommendations").select("id,category,priority,title,summary,status,auto_safe,created_at").order("created_at",{ascending:false}).limit(100),
      supabase.from("website_maintenance_plans").select("status,monthly_report_enabled,next_monthly_report_at").order("created_at",{ascending:false}).limit(1).maybeSingle(),
      supabase.from("website_monthly_reports").select("report_month,status,generated_at,delivered_at,health_summary,performance_summary,recommendations").order("report_month",{ascending:false}).limit(12)
    ]);
    if(!active)return;
    if(p.error||m.error){setCycleError(true);}else{setCycleError(false);setPlan((p.data||null) as CyclePlan|null);setCycleReports((m.data||[]) as CycleReport[]);setCycleAt(Date.now());}
    if(i.error){setError("Reports could not be verified right now. No report or recommendation data was changed.");setLoading(false);return;}
    setRecommendations((i.data||[]) as Recommendation[]);
    setLoading(false);
  }void load();return()=>{active=false;};},[]);

  const openRecommendations=recommendations.filter(r=>r.status==="open");
  const cycle=useMemo(()=>buildCycle(plan,cycleReports,cycleAt),[plan,cycleReports,cycleAt]);
  const monthName=(iso:string,style:"long"|"short")=>new Date(`${iso.slice(0,7)}-01T00:00:00`).toLocaleDateString(undefined,style==="long"?{year:"numeric",month:"long"}:{month:"short"});

  const finished=cycle.months.filter(month=>month.summary!==null);
  const shown=finished.find(month=>month.month===pickedMonth)??cycle.latestReady;
  const value=shown?buildValueView(shown.performance,monthName(shown.month,"long")):null;

  return <main className="nxq-page"><section className="portal-shell">
    <div className="panel-title panel-title-row"><div className="panel-title"><FileClock size={22}/><div><h1>Reports & improvements</h1><p className="subtle">Your monthly report schedule and the improvements recommended for your website.</p></div></div><a className="icon-btn" href="/client/business"><ArrowLeft size={16}/> Business</a></div>
    {error?<div className="auth-error">{error}</div>:null}
    {loading?<div className="empty-state">Loading verified report data...</div>:null}
    {!loading&&!error?<>
      {!cycleError&&shown&&value?<section className="panel panel-wide" data-testid="report-value"><div className="panel-title"><TrendingUp size={20}/><div><h2>What your website brought in</h2><p className="subtle">{monthName(shown.month,"long")}, next to the month before.</p></div></div>
        {finished.length>1?<div className="nxq-range nxq-value-months" role="group" aria-label="Choose a month">{finished.map(month=><button aria-pressed={month.month===shown.month} key={month.month} onClick={()=>setPickedMonth(month.month)} type="button">{monthName(month.month,"short")}</button>)}</div>:null}
        <p className="nxq-value-headline" role="status">{value.headline}</p>
        <dl className="nxq-value-grid">{value.tiles.map(tile=><div className="nxq-value-tile" key={tile.key}><dt>{tile.label}</dt><dd className="nxq-value-number">{tile.value}</dd>{tile.change?<dd className="nxq-value-change">{tile.change}</dd>:null}<dd className="nxq-value-hint">{tile.hint}</dd></div>)}</dl>
        {value.unreadable?<p className="subtle">Calls, bookings and sales could not be read for this month, so they are not shown.</p>:null}
        {value.tiles.length>1?<p className="subtle">One customer can show up in more than one box, for example a call that became a booking.</p>:null}</section>:null}
      <section className="panel panel-wide"><div className="panel-title"><FileClock size={20}/><div><h2>Monthly report cycle</h2><p className="subtle">Monthly reports are prepared on the first of each month.</p></div></div>{cycleError?<div className="auth-error" role="alert">Monthly cycle could not be verified right now. No dates are shown.</div>:<>
        <p>{cycle.state==="active"?(cycle.nextReportAt?`Next report: ${new Date(cycle.nextReportAt).toLocaleDateString(undefined,{year:"numeric",month:"long",day:"numeric"})}.`:"Your next report date is not available yet."):cycle.state==="paused"?`Your maintenance plan is ${(cycle.planStatus||"inactive").replaceAll("_"," ")}, so monthly reports are not being prepared right now.`:cycle.state==="off"?"Monthly reports are switched off for your website.":"Your monthly cycle starts once your website maintenance plan is set up."}</p>
        <p className="subtle">{cycle.latest?`Latest report: ${monthName(cycle.latest.month,"long")} · ${statusLabel[cycle.latest.status]}${cycle.latest.deliveredAt?` · Delivered ${new Date(cycle.latest.deliveredAt).toLocaleDateString()}`:cycle.latest.generatedAt?` · Prepared ${new Date(cycle.latest.generatedAt).toLocaleDateString()}`:""}.`:"No monthly report has been created yet."}</p>
        <ol className="nxq-cycle" aria-label="Last six months">{cycle.months.map(month=><li key={month.month} data-status={month.status}><strong>{monthName(month.month,"short")}</strong><span>{statusLabel[month.status]}</span></li>)}</ol></>}</section>
      {!cycleError&&shown?.summary&&(shown.summary.sentences.length||shown.summary.recommendations.length)?<section className="panel panel-wide" data-testid="report-summary"><div className="panel-title"><FileClock size={20}/><div><h2>Website health and next steps</h2><p className="subtle">From your {monthName(shown.month,"long")} report.</p></div></div>{shown.summary.sentences.map((line)=><p key={line}>{line}</p>)}{shown.summary.recommendations.length?<><h3>Next steps</h3><ul>{shown.summary.recommendations.map((item)=><li key={item}>{item}</li>)}</ul></>:null}<p className="subtle">Page views are included on plans with visitor tracking. Search ranking and page speed are not part of the report yet.</p></section>:null}
      <section className="panel panel-wide"><div className="panel-title"><Lightbulb size={20}/><div><h2>Improvement queue</h2><p className="subtle">Recommendations marked safe may follow the existing guarded automation path; higher-risk changes stay on the review path.</p></div></div>{openRecommendations.length===0?<div className="empty-state">No open recommendations.</div>:openRecommendations.map(r=><article className="owner-message-card" key={r.id}><div className="panel-title panel-title-row"><div><strong>{r.title}</strong><p className="subtle">{r.category} · {r.priority} priority</p></div><span className="status-summary">{r.auto_safe?"Guarded safe path":"Review path"}</span></div><p>{r.summary}</p></article>)}</section>
    </>:null}
  </section></main>;
}
