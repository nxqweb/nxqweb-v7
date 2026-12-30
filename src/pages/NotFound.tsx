import { useEffect } from "react";
import { ArrowLeft } from "lucide-react";
import { appConfig } from "../lib/appConfig";
import { setNoIndex } from "../lib/pageMeta";

// Shown for an address the app does not know (before 2026-12-15 every unknown address silently showed the home page).
// The server still answers 200 (single-page app), so the page asks search engines not to index it.
export function NotFound() {
  useEffect(() => {
    document.title = `Page not found | ${appConfig.productName}`;
    setNoIndex(true);
  }, []);
  return (
    <main className="nxq-page" data-testid="not-found"><section className="portal-shell info-page">
      <div className="panel-title panel-title-row">
        <div className="panel-title"><div><h1>Page not found</h1><p className="subtle">This address does not exist on {appConfig.productName}. It may have moved, or the link has a typo.</p></div></div>
        <a className="icon-btn" href="/"><ArrowLeft size={16} /> Home</a>
      </div>
      <section className="panel panel-wide">
        <h2>Where to next</h2>
        <ul className="info-list">
          <li><a href="/">Home</a></li>
          <li><a href="/plans">Plans and pricing</a></li>
          <li><a href="/examples">Example websites</a></li>
          <li><a href="/why">Why Terium</a></li>
          <li><a href="/portal/login">Log in to your portal</a></li>
          <li><a href="/contact">Contact us</a></li>
        </ul>
      </section>
    </section></main>
  );
}
