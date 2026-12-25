import { useEffect, useState, type ReactNode } from "react";
import { owesCode } from "../lib/twoStep";
import { TwoStepCode } from "./TwoStepCode";

// Stands in front of every signed-in page and the "new password" page. Someone who closed the browser between the password and the code is asked for the code here.
export function TwoStepGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<"checking" | "code" | "open">("checking");
  useEffect(() => { void owesCode().then((owes) => setState(owes ? "code" : "open")); }, []);
  if (state === "checking") return <main className="nxq-page"><div className="empty-state" role="status">Loading Terium…</div></main>;
  return state === "code" ? <TwoStepCode onDone={() => setState("open")} /> : <>{children}</>;
}
