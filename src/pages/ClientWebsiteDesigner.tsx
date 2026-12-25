import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Check, PenLine, Sparkles } from "lucide-react";
import { PlanLimitDialog } from "../components/PlanLimitDialog";
import { TalkField } from "../components/TalkField";
import { limitRequest, readLimitFacts, type LimitKind } from "../lib/planLimit";
import { askForChange, designerLimits, designerWords, isPaidReason, makeDesigns, type ClientDesign, type DesignerAnswer, type DesignerView, type PaidReason, type SiteDesigner } from "../lib/siteDesigner";
import { NO_PREVIEW_BRAND, type PreviewBrand } from "../lib/sitePreview";
import type { UsageDb } from "../lib/accountUsage";
import "../styles/setup-wizard.css";
import "../styles/website-designer.css";

// "Design my website": describe it, answer up to three questions, pick one of three designs, ask for changes, done. Everything that counts (money, limits, checks) is decided on the server;
// this page only shows where things stand. What was typed is kept in this browser tab until the server has it.
const DesignShow = lazy(() => import("../components/DesignShow"));
const STEP_NAMES = ["Describe", "Questions", "Pick", "Change", "Done"];
const STEP_OF: Record<DesignerView["step"], number> = { describe: 0, questions: 1, designing: 2, pick: 2, picked: 3, done: 4 };
const LIMIT_OF: Record<PaidReason, LimitKind> = { allowance_used: "month", feature_share_used: "feature", rounds_used: "design_changes", calls_used: "design_done" };
const kept = "nxq-website-words";
const readKept = (): { words: string; likes: string } => { try { const v = JSON.parse(sessionStorage.getItem(kept) ?? "{}"); return { words: String(v.words ?? ""), likes: String(v.likes ?? "") }; } catch { return { words: "", likes: "" }; } };
const keep = (value: { words: string; likes: string } | null) => { try { if (value) sessionStorage.setItem(kept, JSON.stringify(value)); else sessionStorage.removeItem(kept); } catch { /* private browsing: the words live on this page only */ } };

type Props = { designer: SiteDesigner | null; db: UsageDb | null; logo?: () => Promise<PreviewBrand> };

export function ClientWebsiteDesigner({ designer, db, logo }: Props) {
  const [view, setView] = useState<DesignerView | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">(designer ? "loading" : "ready");
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");
  const [limit, setLimit] = useState<{ kind: LimitKind; note: string } | null>(null);
  const [brand, setBrand] = useState<PreviewBrand>(NO_PREVIEW_BRAND);
  const [words, setWords] = useState(() => readKept().words);
  const [likes, setLikes] = useState(() => readKept().likes);
  const [answers, setAnswers] = useState<string[]>([]);
  const [shown, setShown] = useState(0);
  const [side, setSide] = useState<"new" | "old">("new");
  const [wish, setWish] = useState("");
  const [sure, setSure] = useState(false);
  const here = useRef(true);
  const working = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);

  const take = useCallback((answer: DesignerAnswer, note = "") => {
    if (!here.current) return;
    if (answer.view) setView(answer.view);
    if (answer.ok && !answer.reason) { setProblem(""); return; }
    if (isPaidReason(answer.reason)) { setProblem(""); setLimit({ kind: LIMIT_OF[answer.reason], note }); } else setProblem(designerWords(answer.reason));
  }, []);
  // One thing at a time: a second click while the AI works does nothing.
  const run = useCallback(async (what: string, work: () => Promise<DesignerAnswer | null>, note = "") => {
    if (working.current) return false;
    working.current = true; setBusy(what); setProblem("");
    const answer = await work();
    working.current = false;
    if (!here.current) return false;
    setBusy("");
    if (answer) take(answer, note);
    return answer ? answer.ok : true;
  }, [take]);
  const design = useCallback(() => (designer ? run("designing", async () => { await makeDesigns(designer, take, () => here.current); return null; }) : Promise.resolve(false)), [designer, run, take]);

  useEffect(() => {
    here.current = true;
    if (!designer) return;
    void designer({ action: "state" }).then((answer) => {
      if (!here.current) return;
      setState(answer.view || answer.reason === "setup_first" ? "ready" : "failed");
      take(answer);
      const next = answer.view;
      if (!next) return;
      if (next.words) { setWords(next.words); setLikes(next.likes); }
      setAnswers(next.questions.map((_, i) => next.answers[i] ?? ""));
      if (next.step === "designing") void design(); // it was still busy when the page was closed
    });
    return () => { here.current = false; };
  }, [designer, take, design]);
  useEffect(() => { if (logo) void logo().then((next) => { if (here.current) setBrand(next); }); }, [logo]);
  useEffect(() => { if (view?.step === "describe" || !view) keep(words || likes ? { words, likes } : null); }, [words, likes, view]);
  const step = view?.step ?? "describe";
  const before = useRef(step);
  useEffect(() => { if (before.current !== step) { before.current = step; heading.current?.focus(); } }, [step]);

  async function describe() {
    if (!designer) return;
    let next: DesignerView | null = null;
    const ok = await run("describe", async () => { const answer = await designer({ action: "describe", words, likes }); next = answer.view; return answer; });
    if (!ok || !next) return;
    keep(null); setAnswers((next as DesignerView).questions.map(() => ""));
    if ((next as DesignerView).step === "designing") void design();
  }
  async function answer(given: string[]) { if (designer && await run("answer", () => designer({ action: "answer", answers: given }))) void design(); }
  async function change() {
    if (!designer) return;
    if (await run("change", () => askForChange(designer, wish), wish)) { setSide("new"); setSure(false); }
  }
  async function choose(which: "new" | "old") { if (designer && await run("keep", () => designer({ action: "keep", which }))) setWish(""); }
  const limitFacts = useCallback(() => readLimitFacts(db), [db]);
  async function askTeam(note: string) { return Boolean(db && limit) && !(await db!.rpc("send_client_portal_message", { message_text: limitRequest(limit!.kind, "Designing my website", note) })).error; }

  const preview = (made: ClientDesign) => view ? <Suspense fallback={<div className="empty-state" role="status">Opening your design...</div>}><DesignShow brand={brand} business={view.business} design={made} key={made.name + made.copy.headline} /></Suspense> : null;
  const designs = view?.designs ?? [];
  const open = designs[shown] ? shown : designs.findIndex(Boolean);
  const mine = view && view.picked >= 0 ? designs[view.picked] : null;

  let body;
  if (!designer) body = <div className="panel panel-wide" data-testid="designer-off"><h1>Design my website</h1><p>This is not switched on yet. Your team designs your website from your setup answers.</p><a className="wide-btn" href="/client">Back to your portal</a></div>;
  else if (state === "loading") body = <div className="empty-state" role="status">Loading your design...</div>;
  else if (state === "failed") body = <div className="panel panel-wide"><h1>Design my website</h1><p>{problem || "This could not be loaded right now. Nothing is lost."}</p><button className="wide-btn" onClick={() => window.location.reload()} type="button">Try again</button></div>;
  else body = <>
    <ol aria-label="Steps" className="designer-steps">{STEP_NAMES.map((name, i) => <li aria-current={i === STEP_OF[step] ? "step" : undefined} className={i < STEP_OF[step] ? "done" : i === STEP_OF[step] ? "current" : ""} key={name}>{name}</li>)}</ol>
    {step === "describe" ? <section className="panel panel-wide designer-panel">
      <h1 ref={heading} tabIndex={-1}>Describe your website</h1>
      <p>Talk or type, in your own words. What do you do, who comes to you, what should people feel when they open your site? Then we make three designs, just for you.</p>
      <TalkField disabled={busy !== ""} hint="Say real things: how you work, what you are known for, colors or materials you love, prices or hours if you want them on the site. We only write what you tell us." id="website-words" label="Your business and your website" max={designerLimits.words} onChange={setWords} placeholder="We shuck oysters off a cart on the harbor, Fridays from four. My dad built the cart out of an old boat..." rows={9} value={words} />
      <TalkField disabled={busy !== ""} hint="Names of websites or places, and what you like about them. We never copy them." id="website-likes" label="Websites you like (optional)" max={designerLimits.likes} onChange={setLikes} rows={3} value={likes} />
      <button className="wide-btn" disabled={busy !== "" || !words.trim()} onClick={() => void describe()} type="button">{busy === "describe" ? "Reading what you wrote..." : <>Continue <ArrowRight aria-hidden size={18} /></>}</button>
    </section> : null}
    {step === "questions" && view ? <section className="panel panel-wide designer-panel">
      <h1 ref={heading} tabIndex={-1}>{view.questions.length === 1 ? "One quick question" : `${view.questions.length} quick questions`}</h1>
      <p>Short answers are fine. Leave one empty if it does not fit.</p>
      {view.questions.map((q, i) => <TalkField disabled={busy !== ""} hint={q.hint} id={`website-question-${i}`} key={q.question} label={q.question} max={designerLimits.answer} onChange={(next) => setAnswers((all) => view.questions.map((_, n) => (n === i ? next(all[n] ?? "") : all[n] ?? "")))} rows={3} value={answers[i] ?? ""} />)}
      <button className="wide-btn" disabled={busy !== ""} onClick={() => void answer(answers)} type="button"><Sparkles aria-hidden size={18} /> Make my three designs</button>
    </section> : null}
    {(step === "designing" || step === "pick") && view ? <section className="panel panel-wide designer-panel">
      <h1 ref={heading} tabIndex={-1}>{step === "pick" ? (designs.length === 1 ? "Your design is ready" : "Pick the one that feels like you") : `Making design ${Math.min(view.making, designerLimits.designs)} of ${designerLimits.designs}`}</h1>
      <p>{step === "pick" ? "Look at the pages, on a computer and on a phone. You can still change things after you pick." : busy ? "Each design is made from scratch and then checked, so this takes a few minutes. You can look around below as they come in, or close this page: what is done is kept." : "This stopped before all designs were made. What is done is kept."}</p>
      {step === "designing" ? (busy ? <div aria-hidden className="designer-working"><i /><i /><i /></div> : <button className="wide-btn" onClick={() => void design()} type="button">Keep going</button>) : null}
      {designs.some(Boolean) ? <>
        {designs.length > 1 ? <div aria-label="Your designs" className="designer-choices" role="group">{designs.map((made, i) => made ? <button aria-pressed={open === i} className={open === i ? "designer-choice active" : "designer-choice"} key={made.name + String(i)} onClick={() => setShown(i)} type="button"><small>Design {i + 1}</small><strong>{made.name}</strong></button> : null)}</div> : null}
        {designs[open] ? <>
          {designs[open].idea ? <p className="designer-idea">{designs[open].idea}</p> : null}
          {preview(designs[open])}
          {step === "pick" ? <button className="wide-btn" disabled={busy !== ""} onClick={() => void run("pick", () => designer({ action: "pick", index: open }))} type="button"><Check aria-hidden size={18} /> {busy === "pick" ? "One moment..." : `Pick ${designs[open].name}`}</button> : null}
        </> : null}
      </> : step === "pick" ? <p role="status">Your services changed since these were made, so they no longer fit. Your team can start your designs again: send them a message.</p> : null}
    </section> : null}
    {step === "picked" && view ? <section className="panel panel-wide designer-panel">
      <h1 ref={heading} tabIndex={-1}>{view.offer ? "Here is your change" : "Make it yours"}</h1>
      {view.offer ? <>
        <p role="status">{view.offer.said || "This is how it looks with your change."}</p>
        <div aria-label="Compare" className="site-preview-switch" role="group">{(["new", "old"] as const).map((which) => <button aria-pressed={side === which} className={side === which ? "answer-chip active" : "answer-chip"} key={which} onClick={() => setSide(which)} type="button">{which === "new" ? "With the change" : "Before"}</button>)}</div>
        {side === "new" || !mine ? preview(view.offer.design) : preview(mine)}
        <div className="designer-row"><button className="wide-btn" disabled={busy !== ""} onClick={() => void choose("new")} type="button">Keep the change</button><button className="icon-btn" disabled={busy !== ""} onClick={() => void choose("old")} type="button">Go back to before</button></div>
      </> : mine ? <>
        {preview(mine)}
        <div className="designer-change">
          <TalkField disabled={busy !== ""} hint="For example: warmer colors, the prices higher up, a calmer headline." id="website-change" label="Something you want different?" max={designerLimits.change} onChange={setWish} rows={3} value={wish} />
          <p className="subtle">{view.roundsLeft === 0 ? "You used the changes that come with your website." : `${view.roundsLeft} ${view.roundsLeft === 1 ? "change round" : "change rounds"} left. Put several things in one round if you like.`}</p>
          <button className="icon-btn" disabled={busy !== "" || wish.trim().length < 3} onClick={() => void change()} type="button"><PenLine aria-hidden size={16} /> {busy === "change" ? "Changing your design, this can take a minute or two..." : "Change it"}</button>
        </div>
        {sure ? <div className="designer-sure" role="group" aria-label="Are you sure?"><p>Your team builds your website from this design. After this you ask for changes on the Changes page. Nothing goes online before it is checked.</p>
          <div className="designer-row"><button className="wide-btn" disabled={busy !== ""} onClick={() => void run("finish", () => designer({ action: "finish" }))} type="button">Yes, build this one</button><button className="icon-btn" onClick={() => setSure(false)} type="button">Not yet</button></div></div>
          : <button className="wide-btn" disabled={busy !== ""} onClick={() => setSure(true)} type="button"><Check aria-hidden size={18} /> I'm happy, use this design</button>}
      </> : <p role="status">Your services changed since this was made, so it no longer fits. Send your team a message and they start your designs again.</p>}
    </section> : null}
    {step === "done" ? <section className="panel panel-wide designer-panel">
      <h1 ref={heading} tabIndex={-1}>Your design is set</h1>
      <p>Your team builds your website from it and checks it before anything goes online. You can add your photos in the meantime.</p>
      {mine ? preview(mine) : null}
      <div className="designer-row"><a className="wide-btn" href="/client">Back to your portal</a><a className="icon-btn" href="/client/business/changes">Add your logo and photos</a></div>
    </section> : null}
  </>;

  return (
    <main className="nxq-page">
      <section className="portal-shell website-designer">
        {body}
        {problem && state !== "failed" ? <div className="auth-error" role="alert">{problem}</div> : null}
        {limit ? <PlanLimitDialog facts={limitFacts} kind={limit.kind} note={limit.note} onAsk={askTeam} onClose={() => setLimit(null)} /> : null}
      </section>
    </main>
  );
}
