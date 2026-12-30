import { footerLinks } from "../lib/legalContent";
import { webLinkOn } from "../lib/webLinkConfig";

// Company and legal links for the bottom of public pages.
export function PublicFooterLinks() {
  return (
    <nav className="px-foot-links" aria-label="Company and legal">
      <a href="/why">Why Terium</a>
      {webLinkOn ? <a href="/web-link">Web Link</a> : null}
      {footerLinks.map((link) => <a key={link.href} href={link.href}>{link.label}</a>)}
    </nav>
  );
}
