// The steps of the AI designer for one client, with the database and the AI passed in (design-client-site/index.ts brings the real ones, the tests and the samples bring pretend ones).
//
//   describe -> questions (0 to 3) -> designing (three designs, one AI call each) -> pick -> picked (change rounds, keep the new or the old one) -> done
//
// What must stay true:
//  * One request makes at most ONE AI call, because a function may only run for about two and a half minutes. A design that was sent back is asked for again by the next request.
//  * A number goes up and is saved BEFORE the AI is asked. So nothing is asked twice under the same key, and a page that is closed half way loses at most one answer.
//  * One client's design takes LIMITS.calls AI calls at most, ever, whatever the page or the client does. The money limit comes on top of that.
//  * Asking again with the same words costs nothing: what is there already is handed back.
//  * A design is shown only when it stands apart from every other client's site and from this client's other designs, and when nothing in it was made up. That is checked again when it is picked and when it is finished.
//  * Nothing here builds or publishes. A finished design is only used by the planner, and the owner still approves the site.
import { changeRequest, changeSaid, designMark, designRequest, judgeDesign, LIMITS, normalizeDesign, normalizeFacts, normalizeQuestions, questionsRequest } from "./ai-designer.mjs";

export const EMPTY_WORK = Object.freeze({ v: 1, step: "describe", words: "", likes: "", questions: [], answers: [], designs: [], gave_up: 0, tries: 0, back: null, picked: -1, offer: null, rounds: 0, calls: 0 });
const say = (value, max) => (typeof value === "string" ? value.trim().slice(0, max) : "");
export const readWork = (value) => (value?.v === 1 ? { ...EMPTY_WORK, ...value } : { ...EMPTY_WORK });
export const factsFor = (business, work) => normalizeFacts({ ...business, words: work.words, likes: work.likes, answers: work.questions.map((q, i) => ({ question: q.question, answer: work.answers[i] ?? "" })) });

// What the client's page gets to see. Never costs, keys, reasons a design was sent back, or anything about other clients.
export function publicView(work, business) {
  const facts = factsFor(business, work); const read = (d) => normalizeDesign(d, facts);
  return { step: work.step, business: { name: facts.name, type: facts.type, area: facts.area, pages: facts.pages }, words: work.words, likes: work.likes, questions: work.questions, answers: work.answers, designs: work.designs.map(read), picked: work.picked, offer: work.offer ? { said: work.offer.said, design: read(work.offer.design) } : null, rounds_left: Math.max(0, LIMITS.rounds - work.rounds), making: work.step === "designing" ? work.designs.length + work.gave_up + 1 : 0 };
}

// deps: business (name, type, area, services, goals, brandColor), work, save(work, mark?) , ask(request, key) -> { state: "answered", output } | { state: "stopped", reason } | { state: "failed" }, others() -> marks
export async function designStep(body, deps) {
  let work = readWork(deps.work); const { business } = deps;
  const save = async (change, mark) => { work = { ...work, ...change }; await deps.save(work, mark); };
  const answer = (extra = {}) => ({ ok: true, ...publicView(work, business), ...extra });
  const no = (reason) => ({ ok: false, reason, ...publicView(work, business) });
  const ask = async (request) => { if (work.calls >= LIMITS.calls) return { state: "stopped", reason: "calls_used" }; await save({ calls: work.calls + 1 }); try { return await deps.ask(request, `design-${work.calls}`); } catch { return { state: "failed" }; } };
  const action = body?.action;

  if (action === "state") return answer();
  if (work.step === "done") return no("finished");

  if (action === "describe") {
    const words = say(body.words, LIMITS.words); const likes = say(body.likes, LIMITS.likes);
    if (words.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length < 8) return no("too_short");
    if (!["describe", "questions"].includes(work.step)) return no("already_started");
    if (work.step === "questions" && words === work.words && likes === work.likes) return answer(); // the same words again: the questions are there already
    await save({ step: "describe", words, likes, questions: [], answers: [] });
    const got = await ask(questionsRequest(factsFor(business, work)));
    if (got.state === "stopped") return no(got.reason);
    // Questions only help. If the AI cannot answer now, the designs can start without them.
    const questions = got.state === "answered" ? normalizeQuestions(got.output) : [];
    await save({ step: questions.length ? "questions" : "designing", questions });
    return answer();
  }
  if (action === "answer") {
    if (work.step !== "questions") return answer();
    await save({ step: "designing", answers: work.questions.map((_, i) => say(body.answers?.[i], LIMITS.answer)) });
    return answer();
  }
  if (action === "design") {
    if (work.step !== "designing") return answer();
    const facts = factsFor(business, work); const slot = work.designs.length + work.gave_up;
    const got = await ask(designRequest(facts, slot, work.designs, work.back));
    if (got.state === "stopped") return no(got.reason);
    const judged = got.state === "answered" ? judgeDesign(got.output, facts, await deps.others(), work.designs) : { reasons: [] };
    if (!judged.reasons) await save({ designs: [...work.designs, judged.design], tries: 0, back: null });
    else if (work.tries + 1 < LIMITS.tries) { await save({ tries: work.tries + 1, back: judged.reasons.length ? judged : null }); return answer({ again: true }); }
    else await save({ gave_up: work.gave_up + 1, tries: 0, back: null });
    if (work.designs.length + work.gave_up >= LIMITS.designs) {
      if (work.designs.length) await save({ step: "pick" });
      else { await save({ gave_up: 0 }); return no("no_design"); } // the page then says that the team takes over; trying again later is possible
    }
    return answer();
  }
  if (action === "pick") {
    const index = Number(body.index);
    if (!["pick", "picked"].includes(work.step) || work.rounds > 0 || !Number.isInteger(index) || !work.designs[index]) return no("not_possible");
    // Another client may have taken something close since this one was made.
    const facts = factsFor(business, work); const judged = judgeDesign(work.designs[index], facts, await deps.others());
    if (judged.reasons) return no("taken");
    await save({ step: "picked", picked: index, designs: work.designs.map((d, i) => (i === index ? judged.design : d)) }, designMark(judged.design));
    return answer();
  }
  if (action === "change") {
    const wish = say(body.wish, LIMITS.change);
    if (work.step !== "picked") return no("not_possible");
    if (work.offer) return answer(); // first keep the new or the old one
    if (wish.length < 3) return no("too_short");
    if (work.rounds >= LIMITS.rounds) return no("rounds_used");
    const facts = factsFor(business, work); const wished = { ...facts, answers: [...facts.answers, { question: "What should change?", answer: wish }] };
    const back = work.back?.wish === wish ? work.back : null;
    const got = await ask(changeRequest(facts, work.designs[work.picked], wish, back));
    if (got.state === "stopped") return no(got.reason);
    const judged = got.state === "answered" ? judgeDesign(got.output?.design, wished, await deps.others()) : { reasons: [] };
    if (judged.reasons) {
      if (!back && judged.reasons.length) { await save({ back: { ...judged, wish } }); return answer({ again: true }); }
      await save({ back: null }); return no("change_failed"); // does not count as one of the rounds
    }
    await save({ back: null, rounds: work.rounds + 1, offer: { said: changeSaid(got.output), design: judged.design, wish } });
    return answer();
  }
  if (action === "keep") {
    if (work.step !== "picked" || !work.offer || !["new", "old"].includes(body.which)) return no("not_possible");
    if (body.which === "old") { await save({ offer: null }); return answer(); }
    const { design, wish } = work.offer;
    await save({ offer: null, designs: work.designs.map((d, i) => (i === work.picked ? design : d)), words: `${work.words}\n${wish}`.slice(-LIMITS.words) }, designMark(design)); // what they asked for is now something they told us
    return answer();
  }
  if (action === "finish") {
    if (work.step !== "picked" || work.offer) return no("not_possible");
    const judged = judgeDesign(work.designs[work.picked], factsFor(business, work), await deps.others());
    if (judged.reasons) return no("taken");
    await save({ step: "done", designs: work.designs.map((d, i) => (i === work.picked ? judged.design : d)) }, designMark(judged.design));
    return answer();
  }
  return no("request_invalid");
}

// For the planner: the finished design of this client, or null. words = false: the services were changed after the design was made, so the look and the sections still count but the words have to be written again.
export function finishedDesign(value, business) {
  const work = readWork(value); if (work.step !== "done") return null;
  const raw = work.designs[work.picked]; const facts = factsFor(business, work); const design = normalizeDesign(raw, facts);
  if (design) return { design, facts, words: true };
  const before = normalizeDesign(raw, { ...facts, services: (raw?.copy?.services ?? []).map((s) => s.name) });
  return before ? { design: before, facts, words: false } : null;
}
