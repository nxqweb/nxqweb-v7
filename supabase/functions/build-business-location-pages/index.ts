import { createClient } from "../_shared/database-client.ts";
import type { DynamicDatabase } from "../_shared/dynamic-database.ts";
import { constantTimeEqual } from "../_shared/constant-time-equal.ts";
import { locationFacts, locationPath, locationVerdicts } from "../_shared/location-page.mjs";
import { serverKey } from "../_shared/database-keys.ts";

// Runs when a client adds, changes or closes a location. It decides which locations get a page (location-page.mjs has the rules) and writes that down in client_location_pages.
// It does not touch the website itself: until 2026-12-25 it wrote each page to a branch that nothing ever published. Now build-business-seo-artifacts writes locations/<slug>/index.html for a live website,
// checks a preview and publishes it, and build-business-website does the same in a full build.
type Job = { id:string; client_id:string; project_id:string; job_type:string; payload?:Record<string,unknown>|null };
type JsonRecord = Record<string, unknown>;
type Admin = ReturnType<typeof createClient<DynamicDatabase>>;

const workerName = "build-business-location-pages";
const headers = { "Content-Type":"application/json" };

function secret(name:string){ const v=Deno.env.get(name)?.trim(); if(!v) throw new Error(`Missing protected secret: ${name}`); return v; }
function response(body:unknown,status=200){ return new Response(JSON.stringify(body),{status,headers}); }
function normalizeJob(value:unknown):Job|null{ if(value==null)return null; let v=value; if(typeof v==="string")v=JSON.parse(v); if(Array.isArray(v))v=v[0]??null; if(!v||typeof v!=="object")throw new Error("Invalid location job."); const j=v as Job; if(!j.id||!j.client_id||!j.project_id)throw new Error("Location job missing ids."); return j; }

async function processJob(admin:Admin,job:Job){
  if(job.job_type!=="website_location_seo_refresh")throw new Error("Unsupported location worker job type.");
  const [clientRes,projectRes,locationsRes,servicesRes,deployRes,approvalRes,rowsRes]=await Promise.all([
    admin.from("clients").select("id,status,business_name").eq("id",job.client_id).single(),
    admin.from("projects").select("id").eq("id",job.project_id).eq("client_id",job.client_id).single(),
    admin.from("client_locations").select("*").eq("client_id",job.client_id).order("created_at"),
    admin.from("client_location_services").select("location_id,service_name").eq("client_id",job.client_id).eq("active",true).order("service_name"),
    admin.from("project_deployment_configs").select("production_url").eq("project_id",job.project_id).maybeSingle(),
    admin.from("owner_approval_requests").select("id").eq("client_id",job.client_id).eq("request_type","website_setup_review").eq("status","accepted").limit(1).maybeSingle(),
    admin.from("client_location_pages").select("location_id").eq("project_id",job.project_id),
  ]);
  if(!clientRes.data||!["approved","active"].includes(String(clientRes.data.status)))throw new Error("Client is not eligible for location generation.");
  if(!projectRes.data||!approvalRes.data)throw new Error("Approved project is required.");
  for(const result of [locationsRes,servicesRes,deployRes,rowsRes])if(result.error)throw new Error(`Locations could not be read: ${result.error.message}`);
  const locations=(locationsRes.data||[]) as JsonRecord[];
  const live=Boolean(deployRes.data?.production_url);
  const verdicts=new Map(locationVerdicts(locations).map((entry:{location:JsonRecord;why:unknown})=>[entry.location.id,entry.why]));
  const known=new Set((rowsRes.data||[]).map((row)=>row.location_id));
  // A new location can give an older one its page too (one location alone needs none), so every location is looked at each time.
  const rows=locations.filter((location)=>verdicts.get(location.id)===""||known.has(location.id)).map((location)=>{
    const facts=locationFacts(String(clientRes.data.business_name||"Business"),location,"",(servicesRes.data||[]).filter((service)=>service.location_id===location.id));
    const wanted=verdicts.get(location.id)==="";
    // Before the first publish the page waits as a draft: the first full build brings it along.
    return {client_id:job.client_id,project_id:job.project_id,location_id:location.id,page_slug:String(location.seo_slug),page_title:facts.title,meta_description:facts.description,canonical_path:locationPath(location),
      status:!wanted?"archived":live?"ready":"draft",content:{git_path:`locations/${String(location.seo_slug)}/index.html`,decided_by:workerName},last_generated_at:new Date().toISOString()};
  });
  if(rows.length){const saved=await admin.from("client_location_pages").upsert(rows,{onConflict:"project_id,location_id,page_slug"});if(saved.error)throw new Error(`Location page state failed: ${saved.error.message}`);}
  // A page that is ready queues the refresh by itself (migration 147). A page that has to go does not, so it is queued here, under the same name, so the two never run twice.
  let queued=null;
  if(live&&rows.some((row)=>row.status==="archived")){
    const minute=new Date().toISOString().replace(/\D/g,"").slice(0,12);
    const refresh=await admin.rpc("enqueue_automation_job",{target_client_id:job.client_id,target_project_id:job.project_id,target_job_type:"website_project_seo_refresh",target_idempotency_key:`project:${job.project_id}:seo-refresh:${minute}`,target_payload:{execution_target:"edge",requires_external_worker:true,source:"location_page_removed"},target_run_after:new Date(Date.now()+60000).toISOString(),target_priority:45});
    if(refresh.error)throw new Error(`Website refresh could not be queued: ${refresh.error.message}`);
    queued=refresh.data;
  }
  return {pages:rows.filter((row)=>row.status!=="archived").length,removed:rows.filter((row)=>row.status==="archived").length,website_is_live:live,refresh_job_id:queued};
}

Deno.serve(async(req)=>{
  if(req.method!=="POST")return response({ok:false,error:"Method not allowed."},405);
  const expected=secret("NXQ_AUTOMATION_WORKER_TOKEN"); if(!(await constantTimeEqual(req.headers.get("x-nxq-worker-token")||"",expected)))return response({ok:false,error:"Unauthorized."},401);
  const url=secret("SUPABASE_URL"); const service=serverKey(); const admin=createClient(url,service,{auth:{persistSession:false}});
  let job:Job|null=null;
  try{
    const claim=await admin.rpc("claim_next_external_automation_job",{target_execution_target:"edge",worker_name:workerName,target_job_types:["website_location_seo_refresh"]});
    if(claim.error)throw new Error(`Location claim failed: ${claim.error.message}`); job=normalizeJob(claim.data); if(!job)return response({ok:true,claimed:false});
    const result=await processJob(admin,job);
    const complete=await admin.rpc("complete_external_automation_job",{target_job_id:job.id,worker_name:workerName,target_result:result}); if(complete.error)throw new Error(`Location completion failed: ${complete.error.message}`);
    return response({ok:true,claimed:true,job_id:job.id,result});
  }catch(error){
    const message=error instanceof Error?error.message:"Unknown location generation error";
    if(job?.id)await admin.rpc("fail_external_automation_job",{target_job_id:job.id,worker_name:workerName,target_error:message});
    return response({ok:false,job_id:job?.id||null,error:message},500);
  }
});
