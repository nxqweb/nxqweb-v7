import { createClient } from "npm:@supabase/supabase-js@2";
import { SignJWT, importPKCS8 } from "npm:jose@6";
import type { DynamicDatabase } from "../_shared/dynamic-database.ts";
import { constantTimeEqual } from "../_shared/constant-time-equal.ts";
import { locationPage } from "../_shared/location-page.mjs";
import { lookFromPlan } from "../_shared/plain-pages.mjs";
import { oneSiteKey } from "../_shared/one-site-key.mjs";

type Job = { id:string; client_id:string; project_id:string; job_type:string; payload?:Record<string,unknown>|null };
type JsonRecord = Record<string, unknown>;
type Admin = ReturnType<typeof createClient<DynamicDatabase>>;

const workerName = "build-business-location-pages";
const headers = { "Content-Type":"application/json" };

function secret(name:string){ const v=Deno.env.get(name)?.trim(); if(!v) throw new Error(`Missing protected secret: ${name}`); return v; }
function response(body:unknown,status=200){ return new Response(JSON.stringify(body),{status,headers}); }
async function timedFetch(input:string,init:RequestInit={},timeoutMs=15000){ const c=new AbortController(); const t=setTimeout(()=>c.abort(),timeoutMs); try{return await fetch(input,{...init,signal:c.signal});} finally{clearTimeout(t);} }
async function json(res:Response){ const text=await res.text(); if(!text) return null; try{return JSON.parse(text);}catch{return {message:text};} }
function normalizeJob(value:unknown):Job|null{ if(value==null)return null; let v=value; if(typeof v==="string")v=JSON.parse(v); if(Array.isArray(v))v=v[0]??null; if(!v||typeof v!=="object")throw new Error("Invalid location job."); const j=v as Job; if(!j.id||!j.client_id||!j.project_id)throw new Error("Location job missing ids."); return j; }
function concatBytes(...parts:Uint8Array[]){const length=parts.reduce((sum,part)=>sum+part.length,0);const out=new Uint8Array(length);let offset=0;for(const part of parts){out.set(part,offset);offset+=part.length;}return out;}
function derLength(length:number){if(length<0x80)return Uint8Array.of(length);const bytes:number[]=[];let value=length;while(value>0){bytes.unshift(value&0xff);value=Math.floor(value/256);}return Uint8Array.of(0x80|bytes.length,...bytes);}
function derWrap(tag:number,body:Uint8Array){return concatBytes(Uint8Array.of(tag),derLength(body.length),body);}
function pemBodyBytes(pem:string){const body=pem.replace(/-----BEGIN [^-]+-----/g,"").replace(/-----END [^-]+-----/g,"").replace(/\s+/g,"");const binary=atob(body);return Uint8Array.from(binary,(char)=>char.charCodeAt(0));}
function bytesToPem(label:string,bytes:Uint8Array){let binary="";for(const byte of bytes)binary+=String.fromCharCode(byte);const encoded=btoa(binary);const lines=encoded.match(/.{1,64}/g)?.join("\n")||encoded;return `-----BEGIN ${label}-----\n${lines}\n-----END ${label}-----`;}
function normalizeGithubPrivateKey(raw:string){let pem=raw.trim();if((pem.startsWith('"')&&pem.endsWith('"'))||(pem.startsWith("'")&&pem.endsWith("'")))pem=pem.slice(1,-1);pem=pem.replace(/\\n/g,"\n").replace(/\r\n/g,"\n").trim();if(pem.includes("-----BEGIN PRIVATE KEY-----"))return pem;if(!pem.includes("-----BEGIN RSA PRIVATE KEY-----"))throw new Error("GITHUB_APP_PRIVATE_KEY must be a PKCS#8 or PKCS#1 RSA PEM private key.");const pkcs1=pemBodyBytes(pem);const version=Uint8Array.of(0x02,0x01,0x00);const rsaAlgorithm=Uint8Array.of(0x30,0x0d,0x06,0x09,0x2a,0x86,0x48,0x86,0xf7,0x0d,0x01,0x01,0x01,0x05,0x00);return bytesToPem("PRIVATE KEY",derWrap(0x30,concatBytes(version,rsaAlgorithm,derWrap(0x04,pkcs1))));}

const ghHeaders=(token:string)=>({Accept:"application/vnd.github+json",Authorization:`Bearer ${token}`,"X-GitHub-Api-Version":"2022-11-28","Content-Type":"application/json"});
async function githubToken(opens:string){
  const appId=secret("GITHUB_APP_ID"); const installationId=secret("GITHUB_APP_INSTALLATION_ID");
  const key=await importPKCS8(normalizeGithubPrivateKey(secret("GITHUB_APP_PRIVATE_KEY")),"RS256"); const now=Math.floor(Date.now()/1000);
  const jwt=await new SignJWT({}).setProtectedHeader({alg:"RS256"}).setIssuer(appId).setIssuedAt(now-30).setExpirationTime(now+540).sign(key);
  const res=await timedFetch(`https://api.github.com/app/installations/${installationId}/access_tokens`,{method:"POST",headers:ghHeaders(jwt),body:opens});
  const body=await json(res); if(!res.ok||typeof body?.token!=="string")throw new Error(`GitHub installation token failed (${res.status}).`); return body.token as string;
}
async function getFile(owner:string,repo:string,branch:string,path:string,token:string){
  const res=await timedFetch(`https://api.github.com/repos/${owner}/${repo}/contents/${path}?ref=${encodeURIComponent(branch)}`,{headers:ghHeaders(token)});
  if(res.status===404)return null; const body=await json(res); if(!res.ok)throw new Error(`GitHub lookup failed for ${path} (${res.status}).`); return body;
}
async function putFile(owner:string,repo:string,branch:string,path:string,content:string,token:string,message:string){
  const existing=await getFile(owner,repo,branch,path,token); const sha=typeof existing?.sha==="string"?existing.sha:undefined;
  const encoded=btoa(unescape(encodeURIComponent(content)));
  const res=await timedFetch(`https://api.github.com/repos/${owner}/${repo}/contents/${path}`,{method:"PUT",headers:ghHeaders(token),body:JSON.stringify({message,content:encoded,branch,...(sha?{sha}:{})})});
  const body=await json(res); if(!res.ok)throw new Error(`GitHub write failed for ${path} (${res.status}): ${String(body?.message||"Unknown error")}`); return body;
}
async function processJob(admin:Admin,job:Job){
  if(job.job_type!=="website_location_seo_refresh")throw new Error("Unsupported location worker job type.");
  const locationId=String(job.payload?.location_id||""); if(!locationId)throw new Error("Location job missing location_id.");
  const [clientRes,projectRes,locationRes,deployRes,approvalRes]=await Promise.all([
    admin.from("clients").select("id,status,business_name").eq("id",job.client_id).single(),
    admin.from("projects").select("id,build_plan").eq("id",job.project_id).eq("client_id",job.client_id).single(),
    admin.from("client_locations").select("*").eq("id",locationId).eq("client_id",job.client_id).single(),
    admin.from("project_deployment_configs").select("github_owner,github_repo,production_url").eq("project_id",job.project_id).single(),
    admin.from("owner_approval_requests").select("id").eq("client_id",job.client_id).eq("request_type","website_setup_review").eq("status","accepted").limit(1).maybeSingle(),
  ]);
  if(!clientRes.data||!["approved","active"].includes(String(clientRes.data.status)))throw new Error("Client is not eligible for location generation.");
  if(!projectRes.data||!approvalRes.data)throw new Error("Approved project is required.");
  if(!locationRes.data||locationRes.data.status==="closed")throw new Error("Location is unavailable or closed.");
  if(!deployRes.data?.github_owner||!deployRes.data?.github_repo)throw new Error("Project GitHub infrastructure is not ready.");
  const servicesRes=await admin.from("client_location_services").select("service_name,service_slug,summary").eq("location_id",locationId).eq("active",true).order("service_name");
  if(servicesRes.error)throw new Error(`Location services load failed: ${servicesRes.error.message}`);
  const run=await admin.from("website_automation_runs").select("source_branch").eq("project_id",job.project_id).not("status","in",'(published,failed,cancelled)').order("created_at",{ascending:false}).limit(1).maybeSingle();
  const branch=String(run.data?.source_branch||`safe/location-${String(locationRes.data.seo_slug)}`);
  const token=await githubToken(oneSiteKey(deployRes.data.github_repo,"write"));
  const path=`locations/${String(locationRes.data.seo_slug)}/index.html`;
  // The client's own look needs the shared page styles on this branch. A site that has not been rebuilt since they exist keeps the plain page.
  const styled=Boolean(await getFile(String(deployRes.data.github_owner),String(deployRes.data.github_repo),branch,"pages.css",token));
  const html=locationPage({businessName:String(clientRes.data.business_name||"Business"),location:locationRes.data as JsonRecord,services:(servicesRes.data||[]) as JsonRecord[],look:lookFromPlan(projectRes.data.build_plan),styled,siteUrl:deployRes.data.production_url});
  const write=await putFile(String(deployRes.data.github_owner),String(deployRes.data.github_repo),branch,path,html,token,`Terium: refresh location page ${String(locationRes.data.display_name)}`);
  const commitSha=String(write?.commit?.sha||"");
  const pageTitle=String(locationRes.data.seo_title||`${clientRes.data.business_name} in ${[locationRes.data.city,locationRes.data.state_region].filter(Boolean).join(", ")}`);
  const canonical=`/locations/${String(locationRes.data.seo_slug)}/`;
  const upsert=await admin.from("client_location_pages").upsert({client_id:job.client_id,project_id:job.project_id,location_id:locationId,page_slug:String(locationRes.data.seo_slug),page_title:pageTitle,meta_description:locationRes.data.seo_description,canonical_path:canonical,status:"ready",content:{git_path:path,git_commit_sha:commitSha,generated_by:workerName},last_generated_at:new Date().toISOString()},{onConflict:"project_id,location_id,page_slug"});
  if(upsert.error)throw new Error(`Location page state failed: ${upsert.error.message}`);
  return {location_id:locationId,path,branch,git_commit_sha:commitSha,status:"ready"};
}

Deno.serve(async(req)=>{
  if(req.method!=="POST")return response({ok:false,error:"Method not allowed."},405);
  const expected=secret("NXQ_AUTOMATION_WORKER_TOKEN"); if(!(await constantTimeEqual(req.headers.get("x-nxq-worker-token")||"",expected)))return response({ok:false,error:"Unauthorized."},401);
  const url=secret("SUPABASE_URL"); const service=secret("SUPABASE_SERVICE_ROLE_KEY"); const admin=createClient(url,service,{auth:{persistSession:false}});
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
