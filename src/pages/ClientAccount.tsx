import { useCallback, useEffect, useState } from "react";
import { Bell, Check, CircleUserRound, Gauge, KeyRound, LayoutGrid, LockKeyhole, LogOut, ReceiptText, RefreshCcw } from "lucide-react";
import { AccountDetails } from "../components/AccountDetails";
import { OneTimeAmounts } from "../components/OneTimeAmounts";
import { PaymentReceipts } from "../components/PaymentReceipts";
import { PlanPayCard } from "../components/PlanPayCard";
import { readAccount, type Account } from "../lib/accountRead";
import { nextPayment, payCardFor, planIncludes, planStatus, planTitle, productLines, type ProductLine } from "../lib/accountView";
import { formatUsd } from "../lib/format";
import { paymentRequestMessage } from "../lib/planPayment";
import { signOutToLogin } from "../lib/signOut";
import { whatClientHas } from "../lib/portalTabs";
import { supabase } from "../lib/supabaseClient";
import "../styles/account.css";

const settingsLinks = [
  { href: "/client/settings", label: "Email, password and look", icon: KeyRound },
  { href: "/client/notifications", label: "Notifications", icon: Bell },
  { href: "/client/security-privacy", label: "Your data and privacy", icon: LockKeyhole },
  { href: "/client/billing", label: "Billing and cancelling", icon: ReceiptText },
];

async function send(message: string) {
  if (!supabase) return false;
  return !(await supabase.rpc("send_client_portal_message", { message_text: message })).error;
}
const askForPaymentLink = () => send(paymentRequestMessage());

function PlanCard({ account }: { account: Account }) {
  const { client, plan, planRead } = account;
  const title = planTitle(plan);
  const status = planStatus(client);
  const includes = planIncludes(plan);
  const next = nextPayment(client);
  const pay = payCardFor(client);
  return (
    <section className="panel panel-wide account-plan" data-testid="account-plan">
      <div className="account-plan-head">
        <div>
          <span className="account-kicker">Your plan</span>
          <h2>{title ? title.name : planRead ? "No plan picked yet" : "Your plan could not be loaded"}</h2>
          <p className="account-price">{title ? <>{title.product} plan{client.monthlyPrice !== null ? <> · <strong>{formatUsd(client.monthlyPrice)}</strong> a month</> : " · price agreed with you"}</> : planRead ? "Pick one in Settings, or ask your Terium team which one fits." : "Please try again in a moment."}</p>
        </div>
        {title ? <span className={`account-pill ${status.tone}`}>{status.label}</span> : null}
      </div>
      {title ? <p className="subtle">{status.detail}</p> : null}
      {next.date || next.sentence ? <p className="account-next" data-testid="account-next">{next.date ? <>{pay.show && client.billingStatus !== "active" ? "Payment due" : "Next payment"}: <strong>{new Date(next.date).toLocaleDateString("en-US", { dateStyle: "long" })}</strong></> : next.sentence}</p> : null}
      {title && pay.show ? <PlanPayCard askMessage={paymentRequestMessage()} firstPayment={pay.first} price={client.monthlyPrice ?? 0} send={send} /> : null}
      {title ? <OneTimeAmounts onAskForLink={askForPaymentLink} /> : null}
      {includes.length ? <><h3>What is included</h3><ul className="account-includes">{includes.map((line) => <li key={line}><Check size={16} aria-hidden /><span>{line}</span></li>)}</ul></> : null}
      <div className="account-actions"><a className="wide-btn" href="/client/settings#plan">Change plan</a></div>
    </section>
  );
}

function Products({ account }: { account: Account }) {
  const lines: ProductLine[] = productLines(account.products.items, account.plan?.family ?? "");
  if (account.has.receptionist) lines.push({ key: "receptionist", label: "AI receptionist", detail: "Added to your account", state: "Set up", tone: "good", href: "/client/receptionist" });
  return (
    <section className="panel panel-wide" data-testid="account-products">
      <div className="panel-title"><LayoutGrid size={20} aria-hidden /><h2>What you have</h2></div>
      {!account.products.known ? <p className="subtle" role="status">This list could not be loaded right now. Nothing on your account has changed.</p>
        : lines.length === 0 ? <p className="subtle">Nothing yet. It shows up here once you have picked a plan.</p>
          : <ul className="account-rows">{lines.map((line) => <li key={line.key}><div><strong>{line.label}</strong><span>{line.detail}</span></div><div className="account-side"><span className={`account-pill ${line.tone}`}>{line.state}</span>{line.href ? <a aria-label={`Open ${line.label}`} className="icon-btn" href={line.href}>Open</a> : null}</div></li>)}</ul>}
    </section>
  );
}

function Usage({ account }: { account: Account }) {
  const { lines, unread } = account.usage;
  return (
    <section className="panel panel-wide" data-testid="account-usage">
      <div className="panel-title"><Gauge size={20} aria-hidden /><h2>Usage this month</h2></div>
      {lines.length ? <ul className="account-usage">{lines.map((line) => (
        <li key={line.key}>
          <div className="account-usage-top"><strong>{line.href ? <a href={line.href}>{line.label}</a> : line.label}</strong><span>{line.value}</span></div>
          {line.percent !== null ? <div role="progressbar" aria-label={line.label} aria-valuemax={100} aria-valuemin={0} aria-valuenow={line.percent} aria-valuetext={line.value} className={line.percent >= 100 ? "account-bar full" : "account-bar"}><span style={{ width: `${line.percent}%` }} /></div> : null}
          {line.note ? <p className="subtle">{line.note}</p> : null}
        </li>))}</ul> : null}
      {unread.length ? <p className="subtle" role="status">{unread.join(" and ")} usage could not be checked right now.</p> : null}
      {!lines.length && !unread.length ? <p className="subtle">Nothing you have is counted by the month right now. If that changes, you see it here.</p> : null}
    </section>
  );
}

export function ClientAccount() {
  const [account, setAccount] = useState<Account | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await readAccount();
    if (result.state === "signed_out") { window.location.replace("/portal/login"); return; }
    setFailed(result.state === "failed");
    if (result.state === "ready") setAccount(result.account);
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  return (
    <main className="nxq-page">
      <section className="portal-shell">
        <div className="panel-title panel-title-row">
          <div className="panel-title"><CircleUserRound size={24} aria-hidden /><div><h1>{account?.client.businessName || "Your account"}</h1><p className="subtle">Your plan, what you have, usage, payments and details.</p></div></div>
          <div className="account-actions"><button className="icon-btn" disabled={loading} onClick={() => void load()} type="button"><RefreshCcw size={16} aria-hidden /> Refresh</button><button className="icon-btn" onClick={() => void signOutToLogin()} type="button"><LogOut size={16} aria-hidden /> Log out</button></div>
        </div>
        {failed ? <div className="auth-error" role="alert">Your account could not be loaded right now. Nothing has changed. Please try again in a moment.</div> : null}
        {loading && !account ? <div className="empty-state" role="status">Loading your account...</div> : null}
        {account ? (
          <div className="account-page">
            <PlanCard account={account} />
            <Products account={account} />
            <Usage account={account} />
            <PaymentReceipts businessName={account.client.businessName} />
            <AccountDetails client={account.client} onSaved={(contactName, contactPhone) => setAccount({ ...account, client: { ...account.client, contactName, contactPhone } })} signInEmail={account.signInEmail} teriumId={account.teriumId} website={account.website} websiteExpected={whatClientHas(account.products, { liveWebsite: false, receptionist: false })?.website !== false} websiteRead={account.websiteRead} />
            <nav aria-label="Account settings" className="panel panel-wide account-links">{settingsLinks.map(({ href, label, icon: Icon }) => <a className="icon-btn" href={href} key={href}><Icon size={18} aria-hidden /> {label}</a>)}</nav>
          </div>
        ) : null}
      </section>
    </main>
  );
}
