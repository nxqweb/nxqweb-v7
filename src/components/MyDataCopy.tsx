import { useState } from "react";
import { Download, FileText } from "lucide-react";
import { appConfig } from "../lib/appConfig";
import { downloadFile } from "../lib/csv";
import { copyLine, dataFile, dataPage, type DataCopy } from "../lib/myData";
import { readMyData } from "../lib/myDataReader";
import { supabase } from "../lib/supabaseClient";

// A client's own copy of their data, right away. It is put together in this browser and is not kept anywhere, so there is nothing to wait for and no second copy of anybody's details.
export function MyDataCopy() {
  const [step, setStep] = useState<{ done: number; of: number } | null>(null);
  const [copy, setCopy] = useState<DataCopy | null>(null);
  const [error, setError] = useState("");

  async function make() {
    if (!supabase || step) return;
    setError(""); setCopy(null); setStep({ done: 0, of: 1 });
    try { setCopy(await readMyData(supabase, (done, of) => setStep({ done, of }))); }
    catch (problem) { setError(problem instanceof Error && /^(Sign in|Your business)/.test(problem.message) ? problem.message : "We could not read your data right now. Try again in a moment."); }
    setStep(null);
  }

  const name = copy ? `${appConfig.companyName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-my-data-${copy.madeAt.slice(0, 10)}` : "";
  return (
    <div data-testid="my-data-copy">
      <p className="subtle">Get a copy of everything we keep for your business: messages, inquiries, appointments, orders, customers, payments, reports and more.</p>
      {copy ? null : <button className="wide-btn" type="button" disabled={Boolean(step)} onClick={() => void make()}><Download size={16} /> {step ? `Collecting your data (${Math.round((step.done / step.of) * 100)}%)` : "Get a copy of my data"}</button>}
      {error ? <p className="auth-error" role="alert">{error}</p> : null}
      {copy ? (
        <div className="notice-card success" role="status">
          <strong>{copyLine(copy)}</strong>
          {copy.missing.length ? <p>Not in it, because we could not read it this time: {copy.missing.join(", ")}. Try again later, or write to us.</p> : null}
          <p>It can hold details of your customers, so keep it somewhere safe.</p>
          <div className="client-control-row">
            <button className="wide-btn" type="button" onClick={() => downloadFile(`${name}.html`, dataPage(copy, appConfig.companyName), "text/html;charset=utf-8")}><FileText size={16} /> Download to read</button>
            <button className="icon-btn" type="button" onClick={() => downloadFile(`${name}.json`, dataFile(copy), "application/json")}><Download size={16} /> Download for another program</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
