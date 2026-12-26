import { useState, type FormEvent } from "react";
import { Building2 } from "lucide-react";
import { contactProblem, type AccountClient } from "../lib/accountView";
import { contactEditOn, saveContact } from "../lib/accountContact";

type Props = { client: AccountClient; signInEmail: string; teriumId: string; website: { host: string; href: string } | null; websiteRead: boolean; websiteExpected: boolean; onSaved: (name: string, phone: string) => void };

export function AccountDetails({ client, signInEmail, teriumId, website, websiteRead, websiteExpected, onSaved }: Props) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(client.contactName);
  const [phone, setPhone] = useState(client.contactPhone);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    const problem = contactProblem(name, phone);
    setError(problem); setSaved(false);
    if (problem || busy) return;
    setBusy(true);
    const ok = await saveContact(name, phone).catch(() => false);
    setBusy(false);
    if (!ok) { setError("Your details could not be saved right now. Nothing was changed. Please try again."); return; }
    onSaved(name.trim(), phone.trim()); setEditing(false); setSaved(true);
  }

  const rows: [string, React.ReactNode][] = [
    ["Company name", client.businessName || "Not filled in"],
    ...(website || websiteExpected ? [["Website", website ? <a href={website.href} rel="noreferrer" target="_blank">{website.host}</a> : websiteRead ? "Not live yet" : "Could not be checked right now"] as [string, React.ReactNode]] : []), // a client with only a store or bookings is not told a website is "not live yet"
    ["Contact name", client.contactName || "Not filled in"],
    ["Contact email", client.contactEmail || "Not filled in"],
    ["Phone", client.contactPhone || "Not filled in"],
    ["Sign-in email", signInEmail || "Not available"],
    ...(client.clientCode ? [["Client number", client.clientCode] as [string, string]] : []),
    ...(teriumId && !teriumId.startsWith("NXQ-") ? [["Terium ID", teriumId] as [string, string]] : []), // an ID with the old company name waits for migration 353; the client number above it is enough until then
    ...(client.createdAt ? [["With us since", new Date(client.createdAt).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })] as [string, string]] : []),
  ];

  return (
    <section className="panel panel-wide" data-testid="account-details">
      <div className="panel-title panel-title-row">
        <div className="panel-title"><Building2 size={20} aria-hidden /><h2>Your details</h2></div>
        {contactEditOn && !editing ? <button className="icon-btn" onClick={() => { setName(client.contactName); setPhone(client.contactPhone); setError(""); setSaved(false); setEditing(true); }} type="button">Edit</button> : null}
      </div>
      {saved ? <div className="auth-success" role="status">Saved.</div> : null}
      {editing ? (
        <form onSubmit={(event) => void save(event)}>
          <label className="auth-label" htmlFor="account-contact-name">Contact name</label><input autoComplete="name" className="auth-input" id="account-contact-name" maxLength={120} onChange={(event) => setName(event.target.value)} value={name} />
          <label className="auth-label" htmlFor="account-contact-phone">Phone</label><input autoComplete="tel" className="auth-input" id="account-contact-phone" maxLength={30} onChange={(event) => setPhone(event.target.value)} type="tel" value={phone} />
          {error ? <div className="auth-error" role="alert">{error}</div> : null}
          <div className="account-actions"><button className="wide-btn" disabled={busy} type="submit">{busy ? "Saving..." : "Save"}</button><button className="icon-btn" onClick={() => setEditing(false)} type="button">Cancel</button></div>
        </form>
      ) : (
        <dl className="account-facts">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      )}
      <p className="subtle">{contactEditOn ? "To change your company name, " : "To change your company name, contact name or phone, "}<a href="/client">message your Terium team</a>. You change your sign-in email and password in <a href="/client/settings">Settings</a>.</p>
    </section>
  );
}
