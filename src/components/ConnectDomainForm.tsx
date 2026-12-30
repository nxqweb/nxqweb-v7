import { useState } from "react";
import { supabase } from "../lib/supabaseClient";
import { HelpTerm } from "./HelpTerm";
import { OptionalSection } from "./OptionalSection";
import { whyNot } from "../lib/whyNot";

function normalizeDomainInput(value: string) {
  return value.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
}

function isValidDomainName(value: string) {
  return /^[a-z0-9][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)+$/.test(value);
}

// Connect a domain the client already owns. One box is needed (the domain); the rest is optional. It lives on the Domain page, next to the status it leads to.
export function ConnectDomainForm({ onSaved }: { onSaved: () => Promise<void> | void }) {
  const [domainName, setDomainName] = useState("");
  const [registrar, setRegistrar] = useState("");
  const [dnsProvider, setDnsProvider] = useState("");
  const [notes, setNotes] = useState("");
  const [ownershipConfirmed, setOwnershipConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submitDomainRequest() {
    setError("");
    if (!supabase) return setError("Connecting a domain is temporarily unavailable. Please try again later.");

    const cleanDomain = normalizeDomainInput(domainName);
    if (!cleanDomain) return setError("Enter the domain name you want connected.");
    if (!isValidDomainName(cleanDomain)) return setError("Enter a valid domain like example.com.");
    if (!ownershipConfirmed) return setError("Tick the box to confirm that you own or control this domain.");

    setSaving(true);
    try {
      const result = await supabase.rpc("submit_domain_connection_request", {
        requested_domain_name: cleanDomain,
        requested_registrar_name: registrar.trim() || null,
        requested_dns_provider: dnsProvider.trim() || null,
        requested_client_notes: notes.trim() || null,
        ownership_confirmed: ownershipConfirmed,
      });
      if (result.error) return setError(whyNot(result.error, "The domain could not be saved. Nothing about it was changed."));
      await onSaved();
    } catch {
      setError("The domain could not be saved. Nothing about it was changed.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="panel domain-connect-card" data-testid="connect-domain-form">
      <div className="domain-connect-copy"><h2>Connect a domain you own</h2><p>Type it in, and we show you the exact settings to enter where you bought it. You keep ownership and can point it somewhere else any time.</p></div>
      <form onSubmit={(event) => { event.preventDefault(); void submitDomainRequest(); }}>
        <div className="domain-field"><span className="domain-field-name"><label htmlFor="domain-name">Your domain</label><HelpTerm term="domain" /></span><input autoCapitalize="none" autoComplete="off" id="domain-name" inputMode="url" placeholder="example.com" value={domainName} onChange={(event) => setDomainName(event.target.value)} /></div>
        <OptionalSection defaultOpen={false} hint="Leave out what you do not know. It only helps us give you the right steps." title="Where you bought it, and anything we should know">
          <div className="domain-form-grid">
            <div className="domain-field"><span className="domain-field-name"><label htmlFor="domain-registrar">Where you bought it</label><HelpTerm term="registrar" /></span><input id="domain-registrar" placeholder="Namecheap, GoDaddy, Cloudflare..." value={registrar} onChange={(event) => setRegistrar(event.target.value)} /></div>
            <div className="domain-field"><span className="domain-field-name"><label htmlFor="domain-dns">Who manages its settings, if that is another company</label><HelpTerm term="dns" /></span><input id="domain-dns" placeholder="Usually the same company" value={dnsProvider} onChange={(event) => setDnsProvider(event.target.value)} /></div>
            <label className="domain-field domain-field-wide"><span>Notes</span><textarea placeholder="Tell us if this domain already has email or a live website." value={notes} onChange={(event) => setNotes(event.target.value)} /></label>
          </div>
        </OptionalSection>
        <label className="domain-ownership-box"><input checked={ownershipConfirmed} onChange={(event) => setOwnershipConfirmed(event.target.checked)} type="checkbox" /><span>I confirm I purchased and own or control this domain. I keep ownership, renewal responsibility, and registrar access. Terium Web only provides DNS instructions, verifies the connection, and monitors SSL; Terium Web will never ask for my registrar password or take ownership of the domain.</span></label>
        {error ? <div className="notice-card error" role="alert">{error}</div> : null}
        <button className="wide-btn" disabled={saving} type="submit">{saving ? "Saving..." : "Connect my domain"}</button>
      </form>
    </section>
  );
}
