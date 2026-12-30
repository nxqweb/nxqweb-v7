import { useState, type MouseEvent, type ReactNode } from "react";
import { Copy, Mail } from "lucide-react";
import { useGo } from "./linkGo";
import type { Tone } from "../../lib/webLink";
import { linkInviteAddress } from "../../lib/webLinkApi";

// Small pieces every Web Link page uses.
/** A real link (new tab, copy, middle click all work) that changes the page without loading everything again. */
export function GoLink({ to, children, className, current, label }: { to: string; children: ReactNode; className?: string; current?: boolean; label?: string }) {
  const go = useGo();
  function press(event: MouseEvent) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault(); go(to);
  }
  return <a aria-current={current ? "page" : undefined} aria-label={label} className={className} href={to} onClick={press}>{children}</a>;
}

const toneWords: Record<Tone, string> = { late: "Late", risk: "Look at this", fine: "On track", done: "Done" };
export function ToneChip({ tone, children }: { tone: Tone; children?: ReactNode }) {
  return <span className={`wl-chip is-${tone}`}>{children ?? toneWords[tone]}</span>;
}

/** The link somebody sends by hand. Shown once, because the database keeps only a fingerprint of it. */
export function InviteLink({ invite, about }: { invite: { name: string; email: string; code: string }; about: string }) {
  const [state, setState] = useState<"" | "copied" | "failed">("");
  const link = linkInviteAddress(window.location.origin, invite.code);
  const mail = `mailto:${encodeURIComponent(invite.email)}?subject=${encodeURIComponent(`Invitation: ${about}`)}&body=${encodeURIComponent(`Hello,\n\nhere is your invitation to ${about}. Open the link and use this email address:\n\n${link}\n\nIt works once and for 14 days.`)}`;
  async function copy() { try { await navigator.clipboard.writeText(link); setState("copied"); } catch { setState("failed"); } }
  return (
    <section className="panel panel-wide" data-testid="wl-fresh-invite">
      <div className="panel-title"><Mail size={20} /><div><h2>Send this link to {invite.name}</h2><p className="subtle">We don't send it for you. It works once, for 14 days, and only with {invite.email}. You see it only now.</p></div></div>
      <label className="auth-label" htmlFor="wl-invite-link">Invitation link</label>
      <input className="auth-input" id="wl-invite-link" onFocus={(event) => event.currentTarget.select()} readOnly value={link} />
      {state === "failed" ? <div className="auth-error" role="alert">Could not copy by itself. Select the link and copy it.</div> : null}
      <div className="client-control-row"><button className="wide-btn" onClick={() => void copy()} type="button"><Copy size={16} /> {state === "copied" ? "Link copied" : "Copy link"}</button><a className="icon-btn" href={mail}><Mail size={16} /> Write an email</a></div>
    </section>
  );
}
