// Reads everything the signed-in client may already read about their own business, page by page. Nothing is sent or stored anywhere else.
// Every query names its columns (scripts/test-select-columns-exist.mjs checks them) and its client: the owner's account can read all clients, so the filter must never be left out.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DataCopy, DataPart, DataRow } from "./myData";

const PAGE = 1000; // the most rows one answer can hold
const MOST = 20_000; // per part, so a browser never has to hold a million rows
type Answer = { data: unknown; error: { message: string } | null };
type Query = { order: (column: string, options: { ascending: boolean }) => Query; range: (from: number, to: number) => PromiseLike<Answer> };
type Source = { title: string; about: string; query: (db: SupabaseClient, id: string) => unknown };

const SOURCES: Source[] = [
  { title: "Messages", about: "Everything you and our team wrote, and the website setup you sent.", query: (db, id) => db.from("client_messages").select("created_at,sender_type,message").eq("client_id", id) },
  { title: "Website changes", about: "The changes you asked for.", query: (db, id) => db.from("website_change_requests").select("created_at,request_code,request_type,title,description,status,completed_at").eq("client_id", id) },
  { title: "Website texts", about: "Earlier versions of your website's content.", query: (db, id) => db.from("website_content_revisions").select("created_at,content_key,revision_number,state,payload").eq("client_id", id) },
  { title: "Plan changes", about: "The plan changes you asked for.", query: (db, id) => db.from("client_plan_change_requests").select("created_at,requested_monthly_price,one_time_change_fee,client_note,status,owner_note,resolved_at").eq("client_id", id) },
  { title: "Inquiries", about: "What visitors sent through the contact form on your website.", query: (db, id) => db.from("client_leads").select("created_at,contact_name,contact_email,contact_phone,message,service_area,status").eq("client_id", id) },
  { title: "Files", about: "The files and photos you uploaded.", query: (db, id) => db.from("client_files").select("created_at,file_name,file_type,file_size,status").eq("client_id", id).is("deleted_at", null) },
  { title: "Locations", about: "The places you work from.", query: (db, id) => db.from("client_locations").select("created_at,display_name,address_line1,address_line2,city,state_region,postal_code,country_code,phone,email,service_area,status").eq("client_id", id) },
  { title: "Web addresses", about: "Your own domains.", query: (db, id) => db.from("client_domains").select("created_at,domain_name,status,registrar_name,client_notes,connected_at").eq("client_id", id) },
  { title: "Website reports", about: "Your monthly website reports.", query: (db, id) => db.from("website_monthly_reports").select("created_at,report_month,status,health_summary,seo_summary,performance_summary,recommendations").eq("client_id", id) },
  { title: "Business reports", about: "Your monthly business reports.", query: (db, id) => db.from("client_monthly_business_reports").select("created_at,report_month,status,uptime_summary,seo_summary,analytics_summary,lead_summary,change_summary,recommendations").eq("client_id", id) },
  { title: "Booking page", about: "The settings of your booking page.", query: (db, id) => db.from("booking_workspaces").select("created_at,display_name,intro,timezone,cancellation_policy,public_slug,public_enabled").eq("client_id", id) },
  { title: "Booking services", about: "What people can book.", query: (db, id) => db.from("booking_service_definitions").select("created_at,name,duration_minutes,active").eq("client_id", id) },
  { title: "Booking team", about: "The people customers can pick.", query: (db, id) => db.from("booking_staff_profiles").select("created_at,display_name,status").eq("client_id", id) },
  { title: "Appointment requests", about: "Who asked for which time.", query: (db, id) => db.from("booking_appointment_requests").select("created_at,request_code,status,requested_start_at,requested_end_at,timezone,contact_name,contact_email,contact_phone,notes").eq("client_id", id) },
  { title: "Confirmed appointments", about: "The times you confirmed.", query: (db, id) => db.from("booking_confirmed_appointments").select("created_at,starts_at,ends_at,status,cancelled_at").eq("client_id", id) },
  { title: "Store", about: "The settings of your store.", query: (db, id) => db.from("commerce_storefronts").select("created_at,store_name,store_slug,status,currency_code,public_payment_note").eq("client_id", id) },
  { title: "Product groups", about: "The groups in your store.", query: (db, id) => db.from("commerce_categories").select("created_at,name,description,is_visible").eq("client_id", id) },
  { title: "Products", about: "Everything in your store.", query: (db, id) => db.from("commerce_products").select("created_at,name,sku,short_description,description,status,base_price,compare_at_price,cost_price,currency_code,image_urls").eq("client_id", id) },
  { title: "Product choices", about: "Sizes, scents and other choices, with their stock.", query: (db, id) => db.from("commerce_product_variants").select("created_at,product_id,title,sku,option_values,price,inventory_quantity,is_active").eq("client_id", id) },
  { title: "Customers", about: "The people who bought from your store.", query: (db, id) => db.from("commerce_customers").select("created_at,first_name,last_name,email,phone,default_shipping_address,accepts_marketing").eq("client_id", id) },
  { title: "Orders", about: "Every order in your store.", query: (db, id) => db.from("commerce_orders").select("created_at,order_number,status,payment_status,fulfillment_status,subtotal,discount_total,tax_total,shipping_total,grand_total,currency_code,customer_name,customer_email,customer_phone,shipping_address,customer_note,owner_note,tracking_number,paid_at").eq("client_id", id) },
  { title: "Ordered products", about: "What was in those orders.", query: (db, id) => db.from("commerce_order_items").select("created_at,order_id,product_name,variant_name,sku,quantity,unit_price,line_total").eq("client_id", id) },
];

const rowsOf = (value: unknown): DataRow[] => (Array.isArray(value) ? value.filter((row): row is DataRow => Boolean(row) && typeof row === "object" && !Array.isArray(row)) : []);

async function readAll(source: Source, db: SupabaseClient, id: string): Promise<DataPart> {
  const rows: DataRow[] = [];
  for (let from = 0; from < MOST; from += PAGE) {
    const answer = await (source.query(db, id) as Query).order("created_at", { ascending: false }).order("id", { ascending: false }).range(from, from + PAGE - 1);
    if (answer.error) throw new Error(answer.error.message);
    const page = rowsOf(answer.data);
    rows.push(...page);
    if (page.length < PAGE) return { title: source.title, about: source.about, rows };
  }
  return { title: source.title, about: source.about, rows, more: true };
}

// These have no table a client may read, only a function. A client without that part gets an error or an empty answer, which is not a problem.
async function extraParts(db: SupabaseClient): Promise<DataPart[]> {
  const ask = async (name: "get_my_assistant" | "list_my_membership") => { const answer = await db.rpc(name).then((found) => found, () => null); return (answer && !answer.error && answer.data && typeof answer.data === "object" ? answer.data : {}) as DataRow; };
  let receipts = await db.rpc("current_client_payment_receipts");
  if (receipts.error?.code === "PGRST202") { const older = await db.rpc("current_client_value_history"); receipts = older.error ? older : { ...older, data: (older.data as DataRow | null)?.payments ?? [] } as typeof receipts; }
  if (receipts.error) throw new Error(receipts.error.message);
  const [assistant, membership] = [await ask("get_my_assistant"), await ask("list_my_membership")];
  return [
    { title: "Payments", about: "What you paid us.", rows: rowsOf(receipts.data) },
    { title: "Website questions and answers", about: "The answers your website gives visitors.", rows: rowsOf(assistant.entries) },
    { title: "Members", about: "Your store's member list.", rows: rowsOf(membership.members) },
  ];
}

export async function readMyData(db: SupabaseClient, onStep: (done: number, of: number) => void = () => undefined): Promise<DataCopy> {
  const session = await db.auth.getSession();
  const user = session.data.session?.user.id;
  if (!user) throw new Error("Sign in again first.");
  const me = await db.from("clients").select("id,business_name,contact_name,contact_email,contact_phone,business_type,service_area,current_website,client_code,monthly_price,created_at,cancelled_at").eq("auth_user_id", user).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (me.error || !me.data) throw new Error("Your business was not found.");
  const { id, ...business } = me.data;
  const copy: DataCopy = { business: business.business_name || "Your business", madeAt: new Date().toISOString(), parts: [{ title: "Your business", about: "What we know about your business.", rows: [business] }], missing: [] };
  let done = 0;
  // Four at a time: quick for the client and light for the database.
  const found: (DataPart | null)[] = SOURCES.map(() => null);
  let next = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let index = next++; index < SOURCES.length; index = next++) {
      try { found[index] = await readAll(SOURCES[index], db, id); } catch { copy.missing.push(SOURCES[index].title); }
      onStep(++done, SOURCES.length + 1);
    }
  }));
  copy.parts.push(...found.filter((part): part is DataPart => part !== null));
  try { copy.parts.push(...(await extraParts(db))); } catch { copy.missing.push("Payments"); }
  onStep(SOURCES.length + 1, SOURCES.length + 1);
  return copy;
}
