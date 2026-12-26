import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Check, PenLine, Sparkles } from "lucide-react";
import { PlanLimitDialog } from "../components/PlanLimitDialog";
import { TalkField } from "../components/TalkField";
import { limitRequest, readLimitFacts, type LimitKind } from "../lib/planLimit";
import { askForIdeas, designerLimits, designerWords, isPaidReason, watchDrawing, type DesignerAnswer, type DesignerStep, type DesignerView, type DesignerWork, type PaidReason, type SiteDesigner, type SitePictures } from "../lib/siteDesigner";
import type { UsageDb } from "../lib/accountUsage";
import "../styles/setup-wizard.css";
import "../styles/website-designer.css";

// "Design my website": describe it, answer up to three questions, pick one of three ideas, Claude draws the page, ask for changes, done. Everything that counts (money, limits, checks) is decided on the
// server; this page only shows where things stand. What was typed is kept in this browser tab until the server has it. A drawing goes on when the page is closed.
const DesignShow = lazy(() => import("../components/DesignShow"));
const STEP_NAMES = ["Describe", "Questions", "Pick an idea", "Your page", "Done"];
const STEP_OF: Record<DesignerStep, number> = { describe: 0, questions: 1, ideas: 2, choose: 2, drawing: 3, drawn: 3, done: 4 };
const LIMIT_OF: Record<PaidReason, LimitKind> = { allowance_used: "month", feature_share_used: "feature", rounds_used: "design_changes", calls_used: "design_done" };
const STAGE: Record<DesignerWork["stage"], string> = { drawing: "Drawing it and looking at it on a computer and a phone.", fixing: "Fixing things that were not good enough yet.", polishing: "It is there. A second look and the last touches." };
const kept = "nxq-website-words";
const readKept = (): { words: string; likes: string } => { try { const v = JSON.parse(sessionStorage.getItem(kept) ?? "{}"); return { words: String(v.words ?? ""), likes: String(v.likes ?? "") }; } catch { return { words: "", likes: "" }; } };
const keep = (value: { words: string; likes: string } | null) => { try { if (value) sessionStorage.setItem(kept, JSON.stringify(value)); else sessionStorage.removeItem(kept); } catch { /* private browsing: the words live on this page only */ } };

type Props = { designer: SiteDesigner | null; db: UsageDb | null; pause?: (ms: number) => Promise<void> };
type Which = "new" | "kept";

export function ClientWebsiteDesigner({ designer, db, pause }: Props) {
  const [view, setView] = useState<DesignerView | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">(designer ? "loading" : "ready");
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");
  const [limit, setLimit] = useState<{ kind: LimitKind; note: string } | null>(null);
  const [words, setWords] = useState(() => readKept().words);
  const [likes, setLikes] = useState(() => readKept().likes);
  const [answers, setAnswers] = useState<string[]>([]);
  const [pick, setPick] = useState(-1);
  const [none, setNone] = useState(false);
  const [pictures, setPictures] = useState<Record<Which, SitePictures | "failed" | null>>({ new: null, kept: null });
  const [side, setSide] = useState<Which>("new");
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
  // One thing at a time: a second click while something runs does nothing.
  const run = useCallback(async (what: string, work: () => Promise<DesignerAnswer>, note = "") => {
    if (working.current) return null;
    working.current = true; setBusy(what); setProblem("");
    const answer = await work();
    working.current = false;
    if (!here.current) return null;
    setBusy(""); take(answer, note);
    return answer.ok ? answer.view : null;
  }, [take]);
  const think = useCallback(async () => { if (!designer) return; if (await run("ideas", () => askForIdeas(designer))) { setPick(-1); setNone(false); } }, [designer, run]);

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
      if (next.step === "ideas") void think(); // it was still busy when the page was closed
    });
    return () => { here.current = false; };
  }, [designer, take, think]);
  const step = view?.step ?? "describe";
  useEffect(() => { if (step === "describe") keep(words || likes ? { words, likes } : null); }, [words, likes, step]);

  // While something is being drawn: look how it is doing now and then.
  const drawing = Boolean(view?.working);
  useEffect(() => {
    if (!designer || !drawing) return;
    let wanted = true;
    void watchDrawing(designer, (answer) => take(answer), () => wanted, pause);
    return () => { wanted = false; };
  }, [designer, drawing, take, pause]);
  // The pictures are big, so they are only fetched when they are looked at.
  const offer = Boolean(view?.offer);
  const which: Which = offer && side === "new" ? "new" : "kept";
  const missing = (step === "drawn" || step === "done") && pictures[which] === null;
  useEffect(() => {
    if (!designer || !missing) return;
    let wanted = true;
    void designer({ action: "show", which }).then((answer) => { if (wanted) setPictures((all) => ({ ...all, [which]: answer.pictures ?? "failed" })); });
    return () => { wanted = false; };
  }, [designer, missing, which]);
  const title = `${step}${offer ? "-offer" : ""}`;
  const before = useRef(title);
  useEffect(() => { if (before.current !== title) { before.current = title; heading.current?.focus(); } }, [title]);

  async function describe() {
    if (!designer) return;
    const next = await run("describe", () => designer({ action: "describe", words, likes }));
    if (!next) return;
    keep(null); setAnswers(next.questions.map(() => ""));
    if (next.step === "ideas") void think();
  }
  async function answer(given: string[]) { if (designer && await run("answer", () => designer({ action: "answer", answers: given }))) void think(); }
  async function others() { if (designer && await run("others", () => designer({ action: "other_ideas", wish }))) { setWish(""); void think(); } }
  async function change() { if (designer && await run("change", () => designer({ action: "change", wish }), wish)) { setSide("new"); setSure(false); setPictures((all) => ({ ...all, new: null })); } }
  async function choose(side: "new" | "old") {
    if (!designer || !await run("keep", () => designer({ action: "keep", which: side }))) return;
    setWish(""); setSide("new"); setPictures((all) => ({ new: null, kept: side === "new" ? all.new : all.kept }));
  }
  const limitFacts = useCallback(() => readLimitFacts(db), [db]);
  async function askTeam(note: string) { return Boolean(db && limit) && !(await db!.rpc("send_client_portal_message", { message_text: limitRequest(limit!.kind, "Designing my website", note) })).error; }

  const ideas = view?.ideas ?? [];
  const idea = view && view.picked >= 0 ? ideas[view.picked] : undefined;
  const shown = pictures[which];
  const page = shown === "failed"
    ? <div className="designer-row"><p role="status">The pictures of your page could not be loaded.</p><button className="icon-btn" onClick={() => setPictures((all) => ({ ...all, [which]: null }))} type="button">Try again</button></div>
    : shown ? <Suspense fallback={<div className="empty-state" role="status">Opening your page...</div>}><DesignShow key={which} name={view?.business.name || "your business"} pictures={shown} /></Suspense> : <div className="empty-state" role="status">Opening your page...</div>;
  const dots = <div aria-hidden className="designer-working"><i /><i /><i /></div>;
  const progress = view?.working ? <div className="designer-progress" role="status">{dots}<p>{STAGE[view.working.stage]}</p></div> : null;

  let body;
  if (!designer) body = <div className="panel panel-wide" data-testid="designer-off"><h1>Design my website</h1><p>This is not switched on yet. Your team designs your website from your setup answers.</p><a className="wide-btn" href="/client">Back to your portal</a></div>;
  else if (state === "loading") body = <div className="empty-state" role="status">Loading your design...</div>;
  else if (state === "failed") body = <div className="panel panel-wide"><h1>Design my website</h1><p>{problem || "This could not be loaded right now. Nothing is lost."}</p><button className="wide-btn" onClick={() => window.location.reload()} type="button">Try again</button></div>;
  else body = <>
    <ol aria-label="Steps" className="designer-steps">{STEP_NAMES.map((name, i) => <li aria-current={i === STEP_OF[step] ? "step" : undefined} className={i < STEP_OF[step] ? "done" : i === STEP_OF[step] ? "current" : ""} key={name}>{name}</li>)}</ol>
    {step === "describe" ? <section className="panel panel-wide designer-panel">
      <h1 ref={heading} tabIndex={-1}>Describe your website</h1>
      <p>Talk or type, in your own words. What do you do, who comes to you, what should people feel when they open your site? Then you get three ideas, and the one you pick is drawn from scratch, only for you.</p>
      <TalkField disabled={busy !== ""} hint="Say real things: how you work, step by step, what you are known for, colors or materials you love, prices or hours if you want them on the site. We only write what you tell us." id="website-words" label="Your business and your website" max={designerLimits.words} onChange={setWords} placeholder="We shuck oysters off a cart on the harbor, Fridays from four. My dad built the cart out of an old boat..." rows={9} value={words} />
      <TalkField disabled={busy !== ""} hint="Names of websites or places, and what you like about them. We never copy them." id="website-likes" label="Websites you like (optional)" max={designerLimits.likes} onChange={setLikes} rows={3} value={likes} />
      <button className="wide-btn" disabled={busy !== "" || !words.trim()} onClick={() => void describe()} type="button">{busy === "describe" ? "Reading what you wrote..." : <>Continue <ArrowRight aria-hidden size={18} /></>}</button>
    </section> : null}
    {step === "questions" && view ? <section className="panel panel-wide designer-panel">
      <h1 ref={heading} tabIndex={-1}>{view.questions.length === 1 ? "One quick question" : `${view.questions.length} quick questions`}</h1>
      <p>Short answers are fine. Leave one empty if it does not fit.</p>
      {view.questions.map((q, i) => <TalkField disabled={busy !== ""} hint={q.hint} id={`website-question-${i}`} key={q.question} label={q.question} max={designerLimits.answer} onChange={(next) => setAnswers((all) => view.questions.map((_, n) => (n === i ? next(all[n] ?? "") : all[n] ?? "")))} rows={3} value={answers[i] ?? ""} />)}
      <button className="wide-btn" disabled={busy !== ""} onClick={() => void answer(answers)} type="button"><Sparkles aria-hidden size={18} /> Show me three ideas</button>
    </section> : null}
    {step === "ideas" ? <section className="panel panel-wide designer-panel">
      <h1 ref={heading} tabIndex={-1}>{busy ? "Thinking of ideas for you" : "Your ideas are not ready yet"}</h1>
      <p>{busy ? "Three ideas made from what you told us. This takes a minute or two." : "Something got in the way. What you wrote is kept."}</p>
      {busy ? dots : <button className="wide-btn" onClick={() => void think()} type="button">Try again</button>}
    </section> : null}
    {step === "choose" && view ? <section className="panel panel-wide designer-panel">
      <h1 ref={heading} tabIndex={-1}>{ideas.length === 1 ? "An idea for your website" : "Which one feels like you?"}</h1>
      <p>These are only words for now. The one you pick is drawn as your real home page. You can ask for changes after that, but not switch to another idea.</p>
      <div aria-label="Ideas" className="designer-ideas" role="group">{ideas.map((item, i) => <button aria-pressed={pick === i} className={pick === i ? "designer-idea-card active" : "designer-idea-card"} disabled={busy !== ""} key={item.name + String(i)} onClick={() => setPick(i)} type="button">
        <strong>{item.name}</strong><span>{item.see}</span><span>{item.scroll}</span><small>{item.look}</small><small>{item.why}</small></button>)}</div>
      <button className="wide-btn" disabled={busy !== "" || !ideas[pick]} onClick={() => void run("choose", () => designer({ action: "choose", index: pick }))} type="button"><Check aria-hidden size={18} /> {busy === "choose" ? "Getting started..." : ideas[pick] ? `Draw "${ideas[pick].name}"` : "Pick one first"}</button>
      {view.moreIdeas ? none ? <div className="designer-change">
        <TalkField disabled={busy !== ""} hint="For example: less playful, more about the workshop, no water." id="website-other-ideas" label="What should be different?" max={designerLimits.change} onChange={setWish} rows={2} value={wish} />
        <button className="icon-btn" disabled={busy !== ""} onClick={() => void others()} type="button"><Sparkles aria-hidden size={16} /> Show me three other ideas</button>
      </div> : <button className="icon-btn designer-none" disabled={busy !== ""} onClick={() => setNone(true)} type="button">None of these feel right</button> : null}
    </section> : null}
    {step === "drawing" && view ? <section className="panel panel-wide designer-panel">
      <h1 ref={heading} tabIndex={-1}>Drawing your website</h1>
      {idea ? <p className="designer-idea">{idea.name}. {idea.see}</p> : null}
      {progress}
      <p>This is drawn from scratch, only for you, so it can take up to an hour or so.{view.working && view.working.minutes >= 1 ? ` ${view.working.minutes} ${view.working.minutes === 1 ? "minute" : "minutes"} so far.` : ""} You can close this page. Come back later and it carries on from where it is.</p>
    </section> : null}
    {step === "drawn" && view ? <section className="panel panel-wide designer-panel">
      <h1 ref={heading} tabIndex={-1}>{offer ? "Here is your change" : view.working ? "Working on your change" : "Here is your home page"}</h1>
      {offer ? <>
        <div aria-label="Compare" className="site-preview-switch" role="group">{(["new", "kept"] as const).map((item) => <button aria-pressed={side === item} className={side === item ? "answer-chip active" : "answer-chip"} key={item} onClick={() => setSide(item)} type="button">{item === "new" ? "With the change" : "Before"}</button>)}</div>
        {page}
        <div className="designer-row"><button className="wide-btn" disabled={busy !== ""} onClick={() => void choose("new")} type="button">Keep the change</button><button className="icon-btn" disabled={busy !== ""} onClick={() => void choose("old")} type="button">Go back to before</button></div>
      </> : view.working ? <>
        {progress}
        <p>This takes a few minutes. You can close this page and come back. Below is your page as it was.</p>
        {page}
      </> : <>
        {page}
        <div className="designer-change">
          <TalkField disabled={busy !== ""} hint="For example: warmer colors, the prices higher up, that is not how we hold the tool." id="website-change" label="Something you want different?" max={designerLimits.change} onChange={setWish} rows={3} value={wish} />
          <p className="subtle">{view.roundsLeft === 0 ? "You used the changes that come with your website." : `${view.roundsLeft} ${view.roundsLeft === 1 ? "change round" : "change rounds"} left. Put several things in one round if you like.`}</p>
          <button className="icon-btn" disabled={busy !== "" || wish.trim().length < 3} onClick={() => void change()} type="button"><PenLine aria-hidden size={16} /> {busy === "change" ? "One moment..." : "Change it"}</button>
        </div>
        {sure ? <div className="designer-sure" role="group" aria-label="Are you sure?"><p>Your team builds your website from this. After this you ask for changes on the Changes page. Nothing goes online before it is checked.</p>
          <div className="designer-row"><button className="wide-btn" disabled={busy !== ""} onClick={() => void run("finish", () => designer({ action: "finish" }))} type="button">Yes, build this one</button><button className="icon-btn" onClick={() => setSure(false)} type="button">Not yet</button></div></div>
          : <button className="wide-btn" disabled={busy !== ""} onClick={() => setSure(true)} type="button"><Check aria-hidden size={18} /> I'm happy, use this page</button>}
      </>}
    </section> : null}
    {step === "done" ? <section className="panel panel-wide designer-panel">
      <h1 ref={heading} tabIndex={-1}>Your design is set</h1>
      <p>Your team builds your website from it and checks it before anything goes online. You can add your photos in the meantime.</p>
      {page}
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
