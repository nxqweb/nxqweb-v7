import { useEffect, useState } from "react";
import { ShieldAlert } from "lucide-react";
import { mySteps } from "../lib/twoStep";

// Stays on every owner page until the owner has a second login step. It never blocks the page, so nobody is locked out before they had a chance to set it up.
export function OwnerTwoStepNotice() {
  const [missing, setMissing] = useState(false);
  useEffect(() => { void mySteps().then((steps) => setMissing(steps?.length === 0)).catch(() => {}); }, []);
  if (!missing || window.location.pathname.startsWith("/owner/security")) return null;
  return (
    <aside className="portal-shell" data-testid="owner-two-step-notice" style={{ margin: "16px auto 0", padding: "0 16px" }}>
      <div className="auth-error" role="note"><ShieldAlert aria-hidden="true" size={18} /> Your login opens every client account and needs a second step. It takes two minutes. <a href="/owner/security" style={{ textDecoration: "underline" }}>Set up two-step login</a></div>
    </aside>
  );
}
